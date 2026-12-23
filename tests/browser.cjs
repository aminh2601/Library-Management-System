const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { AxeBuilder } = require("@axe-core/playwright");
const { startTestServer } = require("./helpers");

test("Chrome user journeys and responsive accessibility", { timeout: 180000 }, async t => {
  assert.equal(process.env.TEST_LIBRARY, "yes");
  const { baseUrl } = await startTestServer(t);
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ baseURL: baseUrl, viewport: {width: 1366,height: 900} });
  // Pin light/dark mode so results don't depend on the time of day (FOLIO_TEST_THEME=light|dark).
  const theme = process.env.FOLIO_TEST_THEME === "light" ? "light" : "dark";
  await context.addInitScript(th => {
    localStorage.setItem("folio_lang", "en");
    localStorage.setItem("folio_theme_override", JSON.stringify({ theme: th, until: Date.now() + 864e5 }));
  }, theme);
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const errors = new Set();
  page.on("console", msg => {
    if (msg.type() === "error") console.error(msg.location().url, msg.text());
  });
  page.on("pageerror", err => errors.add(new URL(page.url()).pathname+" "+err.stack));
  const visit = async path => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  };
  async function audit() {
    const path = new URL(page.url()).pathname;
    assert.equal(await page.locator("a button, button a").count(), 0, path);
    for (const width of [1366,390]) {
      await page.setViewportSize({width,height:800});
      const {violations} = await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
      for (const v of violations) errors.add(path+" "+v.id+" "+v.nodes[0].target+" "+v.nodes[0].failureSummary.slice(0,170));
    }
    for (const width of [320,390,768,1366]) {
      await page.setViewportSize({width,height:800});
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 1) console.log(path,width,await page.evaluate(()=>[...document.querySelectorAll("body *")].filter(e=>e.getBoundingClientRect().right>innerWidth).slice(0,4).map(e=>e.tagName+" "+e.className)));
      if (overflow > 1) errors.add(path+" overflow "+width+" by "+overflow);
    }
  }
  t.after(() => console.log([...errors].join("\n")));
  const button = name => page.getByRole("button",{ name, exact:true }).first();
  const submit = () => page.locator("form button[type=submit]").last().click();
  const email = "browser@example.test";
  const password = require("node:crypto").randomBytes(16).toString("hex");
  await visit("/register");
  await page.keyboard.press("Tab");
  assert.ok(await page.locator(":focus").count());
  await audit();
  const inputs = page.locator("form:has(input[type=email]) input");
  for (const [i,value] of ["Browser Reader",email,password,"+84123456789"].entries()) await inputs.nth(i).fill(value);
  await submit();
  await page.waitForURL(baseUrl+"/");
  const action = async (url, click, method="POST") => {
    const pending = page.waitForResponse(r => r.url().includes("/api/"+url) && r.request().method()===method);
    await click();
    const response = await pending;
    assert.ok(response.ok(), url+" "+response.status());
    return response.json();
  };
  await visit("/");
  await audit();
  await page.setViewportSize({width:390,height:844});
  await visit("/search?q=Pride");
  await audit();
  await page.setViewportSize({width:390,height:844});
  await page.locator('a[href="/books/1"]').first().click();
  await button("Favorite").waitFor();
  await audit();
  await action("me/favorites",()=>button("Favorite").click(),"PUT");
  await action("reservations",()=>page.getByRole("button",{name:/^Reserve Copy/}).click());
  await visit("/library");
  await audit();
  await button("Collections").click();
  await button("+ New Collection").click();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({state:"hidden"});
  await button("+ New Collection").click();
  assert.ok(await page.locator("dialog :focus").count());
  await page.locator("form input[required]").last().fill("QA Shelf");
  await action("collections",submit);
  await visit("/books/1");
  await button("Add to Collection").click();
  await action("collections/",()=>page.getByRole("button",{name:/QA Shelf/}).click(),"PUT");
  await action("me/reviews",()=>button("Save Review").click(),"PUT");
  await action("me/progress",()=>page.locator('a[href^="/reader/"]').first().click(),"PUT");
  await audit();
  await page.getByRole("button",{name:/Increase font/}).click();
  await action("me/progress",()=>page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight/2)),"PUT");
  const saved = await page.evaluate(()=>window.scrollY);
  assert.ok(saved>0);
  await page.reload();
  await page.waitForFunction(y=>Math.abs(window.scrollY-y)<60,saved);
  await visit("/books/1");
  await button("Listen Audiobook").click();
  await page.waitForFunction(()=>document.querySelector("audio").currentTime>0);
  await page.getByRole("link",{name:/Browser Reader/}).first().click();
  await page.waitForURL("**/profile");
  await page.waitForFunction(()=>document.querySelector("audio").currentTime>1);
  await action("me/progress",()=>button("Pause").click(),"PUT");
  await page.waitForLoadState("networkidle");
  await audit();
  await action("logout",()=>button("Sign out").click());
  await visit("/forgot-password");
  await audit();
  await page.locator('input[type=email]').fill(email);
  await action("password/forgot",submit);
  const { getOutbox } = require("../backend/services/mailer");
  await visit(getOutbox().at(-1).resetUrl);
  await audit();
  await page.locator('input[type=password]').fill(password+"1");
  await action("password/reset",submit);
  async function login(address,pass) {
    await visit("/login");
    if (address === email) await audit();
    await page.locator('input[type=email]').fill(address);
    await page.locator('input[type=password]').fill(pass);
    await action("login",submit);
    await button("Sign out").waitFor();
  }
  await login(process.env.ADMIN_EMAIL,process.env.ADMIN_PASSWORD);
  await visit("/dashboard");
  assert.equal(await page.locator("audio").getAttribute("src"),null);
  await audit();
  await button("Circulation").click();
  await button("+ Check out Copy").click();
  const form = page.locator("form:has(input[type=date])");
  for (const [i,pattern] of [/Browser Reader/, /Pride and Prejudice/].entries()) {
    const select = form.locator("select").nth(i);
    await select.selectOption(await select.locator("option").filter({hasText:pattern}).first().getAttribute("value"));
  }
  const {loan} = await action("loans",submit);
  await action("logout",()=>button("Sign out").click());
  await login(email,password+"1");
  await page.waitForFunction(()=>document.querySelector("audio").currentTime>=1);
  await page.getByText("Recommended for You",{exact:false}).first().waitFor();
  await visit("/library");
  await action("loans/",()=>button("Renew (+7d)").click());
  await action("logout",()=>button("Sign out").click());
  await login(process.env.ADMIN_EMAIL,process.env.ADMIN_PASSWORD);
  await visit("/dashboard");
  assert.equal(await page.locator("audio").getAttribute("src"),null);
  await button("Circulation").click();
  const db = await require("./helpers").openRootConn(t);
  await db.execute("UPDATE loans SET borrowed=CURDATE()-INTERVAL 10 DAY,due=CURDATE()-INTERVAL 2 DAY WHERE id=?",[loan.id]);
  await action("loans/",()=>button("Check in").click());
  await action("fines/",()=>button("Mark Paid").click());
  await page.getByRole("button",{name:"Mark Paid"}).waitFor({state:"hidden"});
  await page.waitForLoadState("networkidle");
  await audit();
  await button("People").click();
  await audit();
  await button("Policies").click();
  await action("policies",()=>button("Save Policies").click(),"PATCH");
  await audit();
  await button("Audit Logs").click();
  await audit();
  await context.close();
  assert.equal(errors.size,0);
});
