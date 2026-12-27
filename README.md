# AnnotaFlow

AnnotaFlow hỗ trợ gán nhãn bình luận YouTube tiếng Việt. Người duyệt có thể tự chọn nhãn, xem gợi ý của mô hình chạy trên máy (Local) hoặc đối chiếu với mô hình ngôn ngữ qua API (LLM). Ứng dụng lưu riêng dự đoán, quyết định của từng người và nhãn đã phân xử.

Đồ án chuyên ngành của **Hồ Văn Tuấn, Nguyễn Đắc Tùng và Trang Kiểm Tài**, lớp 23DTHD4, Khoa Công nghệ thông tin, HUTECH. Giảng viên hướng dẫn là thầy **Huỳnh Quốc Bảo**.

## Chạy lần đầu trên Windows

1. Cài Python 3.12 bản 64 bit, PostgreSQL 15–18 và Chrome hoặc Edge. Ghi nhớ mật khẩu quản trị PostgreSQL.
2. Tải mã nguồn, giải nén vào một thư mục ngắn như `C:\AnnotaFlow` rồi mở `RUN_NATIVE_WINDOWS.bat`. Lần đầu cần Internet để cài thư viện.
3. Nhập thông tin kết nối PostgreSQL theo yêu cầu. Chương trình tạo môi trường Python, chuẩn bị cơ sở dữ liệu và mở ứng dụng tại [127.0.0.1:8000](http://127.0.0.1:8000).
4. Đăng nhập bằng `tv1` để quản lý hoặc `tv2`, `tv3` để gán nhãn. Mật khẩu demo được tạo trên máy, lưu trong `DEMO_PASSWORD` của `.env.local`.

Đóng cửa sổ ứng dụng do tệp BAT mở sẽ dừng máy chủ web. Khi gặp lỗi cổng, mật khẩu hoặc trình duyệt, xem [hướng dẫn chạy trực tiếp](QUICKSTART_VI.md). Nếu muốn dùng Docker, xem [hướng dẫn Docker trên Windows](docs/WINDOWS_SETUP.md).

**Sau khi tải từ GitHub**, bạn cần chuẩn bị riêng trọng số [PhoBERT và XLM-R](MODELS_VI.md) nếu muốn suy luận bằng các mô hình này. Có thể gán thủ công ngay khi ứng dụng đã chạy. Kho mã không kèm cơ sở dữ liệu đang sử dụng, khóa API, môi trường Python hoặc trọng số lớn.

## Mời thành viên dùng máy khác trong buổi demo

Trên Windows 64 bit, khởi tạo dự án bằng `RUN_NATIVE_WINDOWS.bat` trước. Mở `START_ONLINE.bat` và đăng nhập bằng tài khoản quản lý trong cửa sổ trình duyệt vừa mở. Phiên này dùng chung PostgreSQL với bản trên máy. Lần đầu chạy cần mạng để tải Waitress và cloudflared.

1. Chọn đúng dự án, vào **Quản lý → Thành viên → Mời qua liên kết / email**.
2. Nhập email và chọn vai trò. Chọn **Người gán nhãn** nếu thành viên chỉ cần duyệt bình luận.
3. Để gửi trực tiếp từ Gmail, chạy `CONFIG_EMAIL.bat` trước khi bật phiên, nhập email người gửi và [mật khẩu ứng dụng Google](https://support.google.com/accounts/answer/185833?hl=vi). Mật khẩu được mã hóa theo tài khoản Windows. Nhập `XOA` trong bước cấu hình để gỡ. Khi đã cấu hình, bấm **Gửi lời mời** để hệ thống gửi thư. Nếu muốn tự chia sẻ, bỏ chọn gửi email rồi bấm **Chỉ tạo liên kết**. Hệ thống không tự gửi lại các lời mời cũ.
4. Người nhận mở liên kết, đăng nhập hoặc tạo tài khoản bằng đúng email được mời. Mỗi lời mời chỉ dùng để tham gia một lần. Nếu gửi liên kết thủ công, hãy kiểm tra người nhận vì nhập đúng địa chỉ chưa chứng minh quyền sở hữu hộp thư.

Giữ máy có mạng và cửa sổ lệnh mở. Nhấn **Ctrl+C** để dừng sau khi các tác vụ hoàn tất. [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) tạo địa chỉ mới mỗi lần khởi động, nên hãy gửi lời mời mới khi đổi phiên. Quyền thành viên và nhãn đã lưu vẫn còn. Không chia sẻ đường dẫn quản lý trên máy chủ, khóa API hoặc tài khoản demo.

## Thử quy trình với một nguồn dữ liệu

| Bước | Thao tác | Kết quả cần kiểm tra |
|---|---|---|
| 1 | Vào **Dữ liệu**, nhập văn bản, CSV hoặc bình luận YouTube. | Đúng nguồn, số bình luận và nội dung cần duyệt. |
| 2 | Kiểm tra **Quản lý nhãn** và **Mô hình & API**. | Bộ nhãn phù hợp với mô hình. Nếu chỉ gán thủ công, bỏ qua phần mô hình. |
| 3 | Vào **Gán nhãn sơ bộ**, giữ tùy chọn chuyển cho người duyệt. | Chọn phạm vi, cách tạo gợi ý và dữ liệu gửi đến LLM. |
| 4 | Mở **Duyệt nhãn (HITL)**. | Đọc bình luận, xem ngữ cảnh và bấm nhãn để lưu. Màn hình tổng kết cho biết còn câu nào cần xử lý. |
| 5 | Vào **Kết quả & xuất**. | Kiểm tra nguồn, loại nhãn và số dòng xem trước khi tải tệp. |

Muốn tự gán trước khi xem gợi ý, chọn **Gán thủ công**. Khi trình diễn không có khóa API, có thể dùng [kịch bản với dữ liệu minh họa](docs/DEMO_SCRIPT_VI.md).

## Dữ liệu và kết nối

- PostgreSQL lưu dự án, bình luận, dự đoán và nhãn. Giữ riêng `.env.local`, `.env` và `backend/private_data/`. Giữ ổn định `DJANGO_SECRET_KEY` để đọc lại các khóa đã mã hóa.
- Đặt khóa YouTube trong tài khoản. Cấu hình LLM theo từng dự án ở **Mô hình & API**. Kiểm tra đúng nhà cung cấp trước khi chạy. Yêu cầu thật có thể gửi bình luận, ngữ cảnh và ví dụ đã chọn ra ngoài, đồng thời phát sinh phí.
- Nếu API trả về **401**, kiểm tra khóa và nhà cung cấp trước khi tạo lượt mới. Nếu gặp **429** trong luồng HITL, chờ hết đếm ngược rồi thử lại phần thiếu. Có thể tiếp tục duyệt bằng kết quả Local.
- Bản tĩnh trong `dist/` dùng dữ liệu minh họa. Để lưu nhãn thật hoặc chạy mô hình, mở ứng dụng qua Django.

## Tài liệu theo nhu cầu

| Nhu cầu | Hướng dẫn |
|---|---|
| Chuẩn bị dự án | [Bộ nhãn](docs/LABEL_MANAGEMENT_VI.md) · [Nhà cung cấp API](docs/PROVIDER_SETTINGS_VI.md) |
| Gán và duyệt | [Gán sơ bộ](docs/AUTO_LABEL_VI.md) · [Quyết định của người duyệt](docs/HUMAN_IN_THE_LOOP_VI.md) |
| Đánh giá | [Quy trình thực nghiệm và so sánh ngữ cảnh](docs/EXPERIMENT_PROTOCOL.md) · [Dữ liệu và huấn luyện ViHOS](docs/HUONG_DAN_TICH_HOP_DATASET_VA_MINH_CHUNG_TRAIN.md) |
| Phát triển | [Kiến trúc](docs/ARCHITECTURE.md) · [Mở rộng hệ thống](docs/EXTENDING.md) · [Khởi động](docs/STARTUP_PERFORMANCE_VI.md) · [Kiểm thử](docs/VERIFICATION.md) |
| Phạm vi đồ án | [Chức năng](docs/FEATURE_MATRIX.md) · [Đối chiếu đóng góp](docs/CONTRIBUTION_MATRIX.md) · [Nguồn tham khảo và giấy phép](THIRD_PARTY_NOTICES.md) |

Nhóm tham khảo quy trình của [AnnotaHub](https://github.com/vdhong/AnnotaHub). Hồ sơ nguồn dữ liệu, mã huấn luyện và kết quả có sẵn được giữ trong [bảng kê ViHOS](training/provenance/import_manifest.json).
