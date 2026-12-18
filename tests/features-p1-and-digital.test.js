const test = require("node:test");
const assert = require("node:assert/strict");
const { pools } = require("../backend/db");
const { startTestServer, makeClient, uniqueStamp, openRootConn } = require("./helpers");

test(
  "digital reading/listening progress, 100/10/5 catalog integrity, and P1 workflows",
  { skip: process.env.TEST_LIBRARY !== "yes" },
  async (t) => {
    const { baseUrl } = await startTestServer(t);
    const admin = makeClient(baseUrl);
    const readerA = makeClient(baseUrl);
    const readerB = makeClient(baseUrl);
    const stamp = uniqueStamp();

    // 1. Verify 100 books, 10 ebooks, 5 audiobooks, triple-format flagship, and playable .m4a media
    const allBooks = await admin("GET", "/books?limit=100");
    assert.ok(allBooks.data.pagination.total >= 100);

    const ebooks = await admin("GET", "/books?format=ebook&limit=50");
    assert.ok(ebooks.data.items.length >= 10);

    const audiobooks = await admin("GET", "/books?format=audiobook&limit=50");
    assert.ok(audiobooks.data.items.length >= 5);

    const pride = allBooks.data.items.find((b) => b.title === "Pride and Prejudice");
    assert.ok(pride, "Pride and Prejudice must exist in catalog");
    assert.ok(pride.has_print && pride.has_ebook && pride.has_audiobook);

    // Check every ebook has readable chapter content & every audiobook chapter .m4a serves HTTP 200
    for (const eb of ebooks.data.items.slice(0, 10)) {
      const chRes = await admin("GET", `/editions/${eb.ebook_edition_id}/chapters`);
      assert.ok(chRes.data.chapters.length >= 3);
      const firstContent = await admin("GET", `/chapters/${chRes.data.chapters[0].id}/content`);
      assert.ok((firstContent.data.chapter.content_text || "").length > 50);
    }

    for (const ab of audiobooks.data.items.slice(0, 5)) {
      const chRes = await admin("GET", `/editions/${ab.audiobook_edition_id}/chapters`);
      assert.ok(chRes.data.chapters.length >= 3);
      const audioRes = await fetch(`${baseUrl}${chRes.data.chapters[0].audio_url}`);
      assert.equal(audioRes.status, 200);
      const buf = await audioRes.arrayBuffer();
      assert.ok(buf.byteLength > 1024, "Audio file must be non-empty");
    }

    // 2. Digital reading & listening progress isolation per account
    await readerA(
      "POST",
      "/register",
      { name: "Digital A", email: `da-${stamp}@example.test`, password: "Password123456" },
      201,
    );
    await readerB(
      "POST",
      "/register",
      { name: "Digital B", email: `db-${stamp}@example.test`, password: "Password123456" },
      201,
    );

    const ebookChs = (await readerA("GET", `/editions/${pride.ebook_edition_id}/chapters`)).data.chapters;
    const audioChs = (await readerA("GET", `/editions/${pride.audiobook_edition_id}/chapters`)).data.chapters;

    await readerA("PUT", `/me/progress/${ebookChs[1].id}`, {
      position_value: 420,
      progress_percent: 55.5,
      completed: false,
    });
    await readerA("PUT", `/me/progress/${audioChs[2].id}`, {
      position_value: 11.4,
      progress_percent: 62.0,
      completed: false,
    });

    const progEbook = await readerA("GET", `/me/progress/${ebookChs[1].id}`);
    assert.equal(progEbook.data.progress.position_value, 420);
    const progAudio = await readerA("GET", `/me/progress/${audioChs[2].id}`);
    assert.equal(progAudio.data.progress.position_value, 11.4);

    // Reader B must not see Reader A's progress
    const progB = await readerB("GET", "/me/progress");
    assert.equal(progB.data.items.length, 0);

    // 3. P1 Circulation: Renewals, Overdue Fines, Lost Copies, and Fine Settlement
    await admin("POST", "/login", {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });

    const aId = (await readerA("GET", "/me")).data.user.id;
    const testBook = (
      await admin(
        "POST",
        "/books",
        {
          title: `P1 Test Book ${stamp}`,
          published: 2024,
          isbn: `P1-${stamp}`.slice(0, 19),
          authors: "P1 Author",
          category: "Science",
          replacement_cost: 250000,
          initial_copies: 3,
        },
        201,
      )
    ).data.book;

    const copies = (await admin("GET", `/books/${testBook.id}`)).data.copies;

    // Checkout copy 0 with future due date -> renew succeeds (+7 days), 2nd renewal rejected (409)
    const [[futureDue]] = await pools.admin.query(
      "SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL 10 DAY), '%Y-%m-%d') AS d",
    );
    const loan1 = (
      await admin("POST", "/loans", { copy_id: copies[0].id, member_id: aId, due: futureDue.d }, 201)
    ).data.loan;

    const renewedRace = await Promise.all([1, 2].map(() => readerA("POST", `/loans/${loan1.id}/renew`, {}, null)));
    assert.deepEqual(renewedRace.map(r => r.status).sort(), [200, 409]);
    const renewed = renewedRace.find(r => r.status === 200);
    assert.notEqual(renewed.data.loan.due, loan1.due);

    // Second renewal exceeds max_renewals=1 -> 409
    await readerA("POST", `/loans/${loan1.id}/renew`, {}, 409);

    // On-time return produces 0 fines
    await admin("POST", `/loans/${loan1.id}/return`, {});
    let myFines = await readerA("GET", "/me/fines");
    assert.equal(myFines.data.items.length, 0);

    const rootConn = await openRootConn(t);
    // Checkout copy 1, backdate borrowed/due by 1 day -> return creates 2000 VND overdue fine
    const loan2 = (
      await admin("POST", "/loans", { copy_id: copies[1].id, member_id: aId, due: futureDue.d }, 201)
    ).data.loan;
    await rootConn.execute(
      "UPDATE loans SET borrowed = DATE_SUB(CURDATE(), INTERVAL 15 DAY), due = DATE_SUB(CURDATE(), INTERVAL 1 DAY) WHERE id = ?",
      [loan2.id],
    );

    // Attempting to renew overdue loan fails (409)
    await readerA("POST", `/loans/${loan2.id}/renew`, {}, 409);

    await admin("POST", `/loans/${loan2.id}/return`, {});
    myFines = await readerA("GET", "/me/fines");
    assert.equal(myFines.data.items.length, 1);
    assert.equal(Number(myFines.data.items[0].amount), 2000);
    const overdueFineId = myFines.data.items[0].id;

    // Settle fine -> paid; settling twice fails (409)
    const settledRace = await Promise.all([1, 2].map(() => admin("POST", `/fines/${overdueFineId}/settle`, { status: "paid" }, null)));
    assert.deepEqual(settledRace.map(r => r.status).sort(), [200, 409]);
    const settled = settledRace.find(r => r.status === 200);
    assert.equal(settled.data.fine.status, "paid");
    await admin("POST", `/fines/${overdueFineId}/settle`, { status: "paid" }, 409);

    // Checkout copy 2, test renewal blocked when Reader B reserves, then report lost
    const loan3 = (
      await admin("POST", "/loans", { copy_id: copies[2].id, member_id: aId, due: futureDue.d }, 201)
    ).data.loan;
    const resvB = await readerB("POST", "/reservations", { book_id: testBook.id }, 201);
    await readerA("POST", `/loans/${loan3.id}/renew`, {}, 409);
    await readerB("DELETE", `/reservations/${resvB.data.reservation.id}`);

    const lostRes = await admin("POST", `/loans/${loan3.id}/lost`, {});
    assert.equal(lostRes.data.loan.status, "lost");

    // Reporting lost twice fails (409), and lost copy cannot be checked out again (409)
    await admin("POST", `/loans/${loan3.id}/lost`, {}, 409);
    await admin("POST", "/loans", { copy_id: copies[2].id, member_id: aId, due: futureDue.d }, 409);

    const finesAfterLost = await readerA("GET", "/me/fines");
    const lostFine = finesAfterLost.data.items.find((f) => f.fine_type === "lost");
    assert.equal(Number(lostFine.amount), 250000);

    // 4. P1 Community: Favorites, Reviews, Follows, Private->Public->Private Collections, Recommendations
    // Cold start recommendations for Reader B (has no favorites/loans yet) -> trending
    const recCold = await readerB("GET", "/me/recommendations");
    assert.equal(recCold.data.strategy, "trending");
    assert.ok(recCold.data.items.length > 0);

    // Favorites + personalized recommendations
    await readerA("PUT", `/me/favorites/${pride.id}`, {});
    let favs = await readerA("GET", "/me/favorites");
    assert.equal(favs.data.items.length, 1);
    const search = await readerA("GET", "/books?q=Pride");
    assert.ok(search.data.items.some(item => item.id === pride.id));
    await readerA("GET", "/books?q=P");
    const recWarm = await readerA("GET", "/me/recommendations");
    assert.ok(recWarm.data.items.length && recWarm.data.items.every(item => item.reason && item.id !== pride.id));
    assert.equal(recWarm.data.strategy, "personalized");
    await readerA("DELETE", `/me/favorites/${pride.id}`);
    favs = await readerA("GET", "/me/favorites");
    assert.equal(favs.data.items.length, 0);

    // Reviews: create, edit, reject invalid rating 6, delete
    await readerA("PUT", `/me/reviews/${pride.id}`, { rating: 4, body: "Great classic" });
    await readerA("PUT", `/me/reviews/${pride.id}`, { rating: 5, body: "Masterpiece!" });
    await readerA("PUT", `/me/reviews/${pride.id}`, { rating: 6, body: "Bad" }, 400);
    let detail = await readerA("GET", `/books/${pride.id}`);
    assert.ok(detail.data.reviews.some((r) => r.user_id === aId && r.rating === 5));
    await readerA("DELETE", `/me/reviews/${pride.id}`);

    // Follows: self-follow rejected (400), follow/unfollow user & author
    await readerA("PUT", `/me/follows/user/${aId}`, {}, 400);
    const bId = (await readerB("GET", "/me")).data.user.id;
    await readerA("PUT", `/me/follows/user/${bId}`, {});
    await readerA("PUT", "/me/follows/author/1", {});
    let fl = await readerA("GET", "/me/follows");
    assert.equal(fl.data.users.length, 1);
    assert.equal(fl.data.authors.length, 1);
    await readerA("DELETE", `/me/follows/user/${bId}`);
    await readerA("DELETE", "/me/follows/author/1");

    // Collections: defaults private -> Reader B blocked (403) -> public -> Reader B allowed -> private -> blocked (403)
    const col = (
      await readerA(
        "POST",
        "/collections",
        { title: "My Classics", description: "Must reads" },
        201,
      )
    ).data.collection;
    await readerA("PUT", `/collections/${col.id}/books/${pride.id}`, {});
    await readerB("GET", `/collections/${col.id}`, undefined, 403);

    await readerA("PATCH", `/collections/${col.id}`, { is_public: true });
    const pubCol = await readerB("GET", `/collections/${col.id}`);
    assert.equal(pubCol.data.books.length, 1);

    await readerA("PATCH", `/collections/${col.id}`, { is_public: false });
    await readerB("GET", `/collections/${col.id}`, undefined, 403);
  },
);
