# Folio · Kế hoạch đồ án COMP3030

**17–28/12/2026 · Hybrid Library Management System · Nhóm tự phân công**

Mục tiêu demo là theo chân một độc giả từ lúc tìm sách đến khi mượn bản giấy, đọc ebook hoặc nghe audiobook. Thủ thư xử lý giao dịch và quản trị viên kiểm chứng số liệu, quyền truy cập ngay trên cùng dữ liệu MySQL.

## 1. Mốc bàn giao

Theo mục 3–9 của `COMP3030_Final_Group_Project_Fall2026.docx`. Các ngày ngoài hạn của môn là lịch làm việc đề xuất.

| Hạn | Việc cần hoàn tất |
|---|---|
| 13/12 | Mốc đăng ký nhóm và đề tài đã qua. Kiểm tra trạng thái trên Canvas |
| **18/12** | Nhận xét đề xuất của nhóm khác. Lưu phản hồi nhận được, quyết định áp dụng và lý do |
| **25/12** | Nộp thiết kế gồm ERD, DDL và bảng phân công do nhóm điền. Đối chiếu với schema chạy thật |
| **27/12** | Nộp report PDF và slides PDF trên Canvas. Công bố mã nguồn trên GitHub, kiểm tra link và cài lại từ bản nộp |
| **28/12** | Trình bày 10–15 phút và trả lời câu hỏi |

## 2. Phạm vi và thứ tự ưu tiên

| Mức | Phạm vi | Quyết định khi trễ |
|---|---|---|
| P0 | Toàn bộ yêu cầu chấm điểm, bốn vai trò, đăng ký và đăng nhập, CRUD, tìm kiếm, đặt trước, mượn trả, báo cáo, giao diện VI/EN, đọc và nghe có lưu vị trí, 100 đầu sách thật gồm 10 ebook và 5 audiobook | Bảo vệ thời gian kiểm thử và tài liệu. Báo rõ phần thiếu nếu có |
| P1 | Phạm vi đã chọn để hoàn thiện Folio gồm quên mật khẩu, gia hạn, phạt trễ, mất sách, yêu thích, đánh giá, theo dõi, hồ sơ công khai, bộ sưu tập và gợi ý cá nhân | Làm theo từng luồng hoàn chỉnh, ưu tiên nghiệp vụ thư viện. Ghi riêng phần chưa nghiệm thu |
| P2 | Màu nền tự đổi theo bìa, hẹn giờ ngủ, kéo thả bộ sưu tập, tổng kết năm | Chỉ làm khi P0 và P1 đã đạt |

**Giả định cần kiểm chứng sớm** — 10 ebook và 5 audiobook thuộc danh mục 100 đầu sách và có thể trùng tựa. Ưu tiên ít nhất một tựa đủ ba định dạng (*Pride and Prejudice*, *The Art of War*, *Alice's Adventures in Wonderland*, *A Study in Scarlet*, *The Time Machine*). Dùng nội dung số có quyền truy cập mở (Project Gutenberg + narration AAC cục bộ) cho bản demo.

## 3. Kế hoạch theo giai đoạn

Mỗi dòng chỉ được đánh dấu khi có bằng chứng ở cột cuối. Chạy song song phần dữ liệu, giao diện và tài liệu sau khi thống nhất mô hình. Ghi hình và lưu kết quả kiểm thử ngay khi hoàn thành từng luồng.

| Xong | Giai đoạn | Ngày | Đầu ra và tiêu chí nghiệm thu |
|---|---|---|---|
| [x] | 0 · Rà soát tĩnh | 17/12 | Xác định phần giữ lại, phần thay thế và khoảng trống bên dưới |
| [ ] | 1 · Yêu cầu | 17–18/12 | Đã hoàn tất ma trận quyền, quy tắc mượn ([requirements.md](docs/requirements.md)), nguồn sách ([catalog-sources.md](docs/catalog-sources.md)), thử mở 10 ebook & phát 5 audiobook. Còn chờ buổi peer review ngày 18/12 trên Canvas |
| [x] | 2 · Thiết kế | 18–19/12 | ERD có lực lượng quan hệ, từ điển dữ liệu 28 bảng, khóa, chỉ mục, giải thích 3NF và đối chiếu *Pride and Prejudice* + `SHOW CREATE TABLE` trong [database-design.md](docs/database-design.md) |
| [x] | 3 · Giao diện | 19–20/12 | React + Vite (`frontend/src/`) với Midnight Amber, VI/EN, bàn phím focus, responsive mobile/desktop, `npm run build` thành công |
| [x] | 4 · MySQL | 19–20/12 | Dựng mới 28 bảng, 3 view, 6 procedure (`SQL SECURITY DEFINER`), 3 trigger và 5 tài khoản tối thiểu. Test và benchmark chạy trên MySQL 8.0.46, `SHOW GRANTS` chụp trên MySQL 9.7.2 (trong [security-and-grants.md](docs/security-and-grants.md)) |
| [x] | 5 · Express | 20–21/12 | API REST theo tài nguyên (`backend/routes/*.js`), đăng ký/đăng nhập/đăng xuất/khôi phục mật khẩu, kiểm tra quyền và `tests/library.test.js` pass |
| [x] | 6 · Reader | 21–22/12 | Guest tìm/lọc sách, Reader đặt/hủy giữ chỗ, gia hạn, cô lập lịch sử theo chủ sở hữu (đã kiểm chứng trong test) |
| [x] | 7 · Nội dung số | 21–23/12 | Đọc ebook (Lora, TOC, Midnight/Sepia/Paper), nghe `.m4a` qua root player, lưu & khôi phục đúng chương/vị trí theo tài khoản |
| [x] | 8 · Dashboard | 21–23/12 | Thủ thư CRUD & mượn trả/phạt, Admin quản lý quyền/chính sách/audit log, biểu đồ Chart.js + `DENSE_RANK()` khớp truy vấn đối soát (`tests/reports.test.js`) |
| [x] | 9 · Dữ liệu và P1 | 18–24/12 | Nạp đủ 100 đầu sách / 233 bản sao / 10 ebook / 5 audiobook (15 `.m4a` + 100 `.svg`). Toàn bộ luồng P1 nghiệm thu pass trong `tests/features-p1-and-digital.test.js` |
| [x] | 10 · Kiểm chứng | 23–26/12 | Toàn bộ 5 suite test pass (`npm run test:isolated`, 0 failed, 0 skipped) trong [test-report.md](docs/test-report.md); benchmark trên 100k lượt mượn cho truy vấn A (17.6 ms → 0.058 ms, 303.4x) và 110k cho B1/B2 trong [benchmark-results.md](docs/benchmark-results.md) |
| [ ] | 11 · Bàn giao | 25–28/12 | Đã viết [presentation-script.md](docs/presentation-script.md) và cập nhật [README.md](README.md). Còn phần đẩy lên GitHub nhóm, xuất 2 PDF nộp Canvas (27/12) và diễn tập bảo vệ (28/12) |

**Điểm kiểm soát ngày 23/12** — Chuỗi tìm sách → đặt chỗ → mượn → trả → cập nhật báo cáo đã chạy thông và kiểm chứng tự động qua `npm run test:isolated`.

## 4. Kiến trúc và chuyển đổi

| Vị trí | Hiện trạng và kế hoạch |
|---|---|
| `backend/db.js`, `backend/setup.js` | Đã giữ mysql2, scrypt, tách 5 role runtime (`folio_guest`, `folio_reader`, `folio_librarian`, `folio_admin`, `folio_auth`), dấu nháy ngược quanh `` `library` `` trên MySQL 9.7 |
| `backend/server.js`, `backend/routes/` | Đã tách thành REST API theo tài nguyên (`/books`, `/loans`, `/reservations`, `/editions`, `/collections`, `/reports/loans`, `/users`, `/policies`, `/audit-logs`) |
| `database/` | `schema.sql`, `views.sql`, `triggers.sql`, `procedures.sql`, `grants.sql`, `seed.sql`, `seed_catalog.sql`, `migrate_v1_to_v2.sql`, `reports.sql`, `benchmark.sql` |
| `frontend/src/` | React + Vite (`pages/`, `components/`, `context/`, `i18n/`, `styles/`), Midnight Amber + Chart.js, phục vụ build `frontend/dist/` cùng origin |
| `tests/` | `library.test.js`, `concurrency.test.js`, `security.test.js`, `reports.test.js`, `features-p1-and-digital.test.js` chạy qua `npm run test:isolated` |
| `docs/` | Đã hoàn thiện `requirements.md`, `database-design.md`, `security-and-grants.md`, `benchmark-results.md`, `catalog-sources.md`, `test-report.md`, `presentation-script.md` |
