# Kiểm thử AnnotaFlow

## Kết quả trên Windows ngày 22/12/2026

Lần kiểm tra này dùng [mã ứng dụng 3bb68e4](https://github.com/trangtai235/DACN/commit/3bb68e473b025519924a17ca5d5c0c42800a0943), Python 3.12.8, PostgreSQL 18.6 và Chrome. Trường `commit` trong [SOURCE_VERSION.json](../SOURCE_VERSION.json) ghi mốc mã ứng dụng đã kiểm tra. Các lần cập nhật tài liệu sau đó có mã commit riêng.

| Hạng mục | Kết quả |
|---|---|
| Django | `check` không báo lỗi. `makemigrations --check --dry-run` không phát hiện thay đổi cần tạo migration. |
| Kiểm thử tự động | 211/211 bài đạt trên ba cơ sở dữ liệu thử nghiệm riêng, không có bài bị bỏ qua. Trong đó có 7 bài dùng Playwright và 3 bài kiểm tra cửa sổ ứng dụng trên Windows. |
| Giao diện | 82 mô-đun JavaScript đạt kiểm tra cú pháp và liên kết. Dựng lại trong thư mục tạm cho ra 63 tệp khớp từng byte với `dist/`. |
| Xuất dữ liệu | 16 bộ chuyển đổi tạo được kết quả. Đã kiểm tra Unicode và nhãn BIO khi chỉ chọn một phần từ. |
| ViHOS | Đọc được 5 tệp CSV, đối chiếu trọng số của 3 mô hình với bảng kê và chạy thử lệnh XLM-R base bằng `--dry-run`. |

Các bài kiểm thử dùng dữ liệu riêng và phản hồi mô phỏng cho dịch vụ bên ngoài. Lần kiểm tra này không gọi LLM tính phí hay huấn luyện lại mô hình. Để đánh giá chất lượng nhãn, xem [quy trình thực nghiệm](EXPERIMENT_PROTOCOL.md). [Cấu hình GitHub Actions](../.github/workflows/tests.yml) khai báo PostgreSQL 15, 16, 17 và 18 trên Ubuntu. Bảng trên chỉ ghi kết quả chạy tại máy Windows.

## Cách kiểm tra lại

Cài môi trường theo [hướng dẫn Windows](../QUICKSTART_VI.md) và cài Node.js. Chuẩn bị một cơ sở dữ liệu PostgreSQL riêng, tài khoản có quyền tạo cơ sở dữ liệu thử nghiệm và tệp `.env.test` ở thư mục gốc. Khai báo `DJANGO_SECRET_KEY`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST` và `DB_PORT` bằng giá trị dành cho kiểm thử. Dùng cửa sổ PowerShell mới và kiểm tra các biến môi trường có sẵn vì chúng được ưu tiên hơn tệp cấu hình.

Mở PowerShell tại thư mục gốc. Để chạy cả các bài trình duyệt, cài gói Node.js `playwright`, đặt `ANNOTAFLOW_PLAYWRIGHT_MODULE` thành đường dẫn tuyệt đối đến thư mục gói và `ANNOTAFLOW_BROWSER_EXECUTABLE` thành đường dẫn đến Chrome hoặc Edge. Trên Windows, đặt thêm `$env:ANNOTAFLOW_NATIVE_LIFECYCLE_TESTS = '1'`. Nếu thiếu điều kiện, một số bài sẽ được bỏ qua.

```powershell
$env:ANNOTAFLOW_ENV_FILE = (Resolve-Path .\.env.test -ErrorAction Stop).Path
.\.venv\Scripts\python.exe scripts/build_frontend.py --if-changed
npm run check
npm run test:exports
Push-Location backend
try {
    New-Item -ItemType Directory -Force -Path .\backend\private_data\verification | Out-Null
    ..\.venv\Scripts\python.exe manage.py check
    ..\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
    ..\.venv\Scripts\python.exe manage.py test tests --verbosity 2
} finally {
    Pop-Location
}
```

Lệnh trên chạy cả bộ trong một lần. Trong lần kiểm tra ngày 22/12, cùng bộ kiểm thử được chia thành ba phần gồm 205, 4 và 2 bài. Kiểm tra số bài đã chạy, số bỏ qua và kết quả từng lệnh. Các kịch bản trình duyệt ghi ảnh và tệp JSON theo thư mục làm việc. Với lệnh trên, chúng nằm trong `backend/backend/private_data/verification/`. Giữ các tệp này ngoài Git.

## Tra cứu minh chứng

- [Kiểm thử ngữ cảnh YouTube](../backend/tests/test_youtube_context.py) và [kiểm thử thao tác so sánh trên trình duyệt](../backend/tests/test_context_study_browser.py) kiểm tra cách ghi nhận và đối chiếu từng lượt.
- [Hướng dẫn ViHOS](HUONG_DAN_TICH_HOP_DATASET_VA_MINH_CHUNG_TRAIN.md) giải thích cách đối chiếu dữ liệu, trọng số và nhật ký huấn luyện.
- Kế hoạch ban đầu, phân công, nhật ký triển khai và hồ sơ bàn giao vẫn có trong [lịch sử tài liệu trước khi hợp nhất](https://github.com/trangtai235/DACN/tree/3bb68e473b025519924a17ca5d5c0c42800a0943/docs).
