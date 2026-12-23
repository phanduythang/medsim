# MEDSIM – đưa lên Cloudflare để có tài khoản lớp học và bảng xếp hạng

Gói này gồm: `public/index.html` (game), `worker.js` (máy chủ lưu điểm), `schema.sql` (bảng dữ liệu), `wrangler.jsonc` (cấu hình).

Lưu ý: phần máy chủ đã được chạy thử bằng cơ sở dữ liệu giả lập, chưa được chạy trên tài khoản Cloudflare thật.

## Cần chuẩn bị

- Một máy tính có cài Node.js (bản 20 trở lên).
- Tài khoản Cloudflare (gói miễn phí là đủ cho quy mô một lớp, một khoa).

## Các bước (làm một lần, khoảng 10 phút)

Giải nén gói, mở cửa sổ dòng lệnh tại thư mục vừa giải nén, rồi chạy lần lượt:

1. Đăng nhập Cloudflare:

   `npx wrangler login`

2. Tạo cơ sở dữ liệu:

   `npx wrangler d1 create medsim`

   Lệnh in ra một dòng `database_id`. Mở file `wrangler.jsonc`, dán mã đó thay cho chữ `DÁN_MÃ_DATABASE_VÀO_ĐÂY`.

3. Tạo bảng:

   `npx wrangler d1 execute medsim --remote --file=schema.sql`

4. Đặt mã quản trị cho giảng viên (tự chọn một chuỗi dài, khó đoán):

   `npx wrangler secret put ADMIN_KEY`

5. Đưa lên mạng:

   `npx wrangler deploy`

   Lệnh in ra địa chỉ dạng `https://medsim.<tên-tài-khoản>.workers.dev`. Đó là link gửi cho học viên.

## Cách dùng

- Học viên mở link, nhập **mã học viên** và **mã lớp** (ví dụ `BSNT-K2026`), rồi chơi. Điểm mỗi lượt tự lưu; bảng xếp hạng hiện ngay ở màn chọn ca.
- Không có mật khẩu. Mỗi mã học viên gắn với thiết bị đăng ký đầu tiên; người khác trong cùng lớp không dùng lại được mã đó.
- Giảng viên tải toàn bộ điểm về Excel: mở `https://<địa chỉ>/api/export?key=<mã quản trị>&klass=<mã lớp>`.
- Muốn chỉ cho phép một số mã lớp: vào trang quản trị Cloudflare, mục Workers, chọn `medsim`, Settings, Variables, thêm biến `CLASS_CODES` với giá trị như `BSNT-K2026,CKI-K12`.

## Giới hạn cần biết

- Điểm do trình duyệt của học viên tự tính rồi gửi lên. Người biết kỹ thuật có thể gửi điểm giả. Phù hợp để luyện tập và thi đua trong lớp; **chưa đủ tin cậy để chấm điểm thi chính thức**. Muốn chấm thi, phải chuyển phần tính điểm lên máy chủ.
- Hệ thống chỉ lưu mã học viên, mã lớp và điểm; không lưu họ tên, không lưu dữ liệu người bệnh. Nên dùng mã số thay cho họ tên thật.
- Học viên đổi điện thoại sẽ phải dùng mã mới (hoặc giảng viên xóa dòng cũ trong bảng `players`).
- Cập nhật game: thay file `public/index.html` rồi chạy lại `npx wrangler deploy`.

## Tài khoản người chơi (cập nhật)

- Người chơi tạo tài khoản bằng tên đăng nhập và mật khẩu ngay trong game. Máy chủ không lưu mật khẩu, chỉ lưu kết quả băm PBKDF2-SHA256 100.000 vòng kèm muối ngẫu nhiên.
- Mỗi lần đăng nhập ở thiết bị mới sẽ làm phiên ở thiết bị cũ hết hiệu lực.
- Đăng nhập Google chỉ bật khi đặt biến `GOOGLE_CLIENT_ID`. Tạo mã này tại Google Cloud Console (APIs & Services, Credentials, OAuth client ID, loại Web application) và thêm địa chỉ game vào mục Authorized JavaScript origins.
- Trên Cloudflare Pages, mã máy chủ nằm ở `public/_worker.js` (bản sao của `worker.js`).
