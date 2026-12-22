# Chạy AnnotaFlow bằng Docker trên Windows

Nếu muốn chạy trực tiếp bằng Python và PostgreSQL đã cài trên máy, xem [hướng dẫn Windows](../QUICKSTART_VI.md). Cả hai cách đều dùng cổng 8000 nên chỉ mở một bản tại một thời điểm.

## Chuẩn bị

Cài [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) với Linux containers và Python 3 để tạo cấu hình lần đầu. Mở Docker Desktop, đợi Docker Engine sẵn sàng rồi mở PowerShell tại thư mục chứa `docker-compose.yml`.

```powershell
docker --version
docker compose version
docker info
```

Nếu PowerShell không tìm thấy `docker`, kiểm tra lại cài đặt rồi mở cửa sổ PowerShell mới. Nếu đã có lệnh nhưng `docker info` không kết nối được, kiểm tra trạng thái Docker Engine.

## Khởi động

Chạy `.\START_WINDOWS.bat`. Khi chưa có `.env`, tệp BAT gọi `scripts/setup_env.py` để tạo thông tin đăng nhập và cấu hình PostgreSQL. Sau đó Docker Compose dựng và chạy bốn dịch vụ.

| Dịch vụ | Nhiệm vụ |
|---|---|
| `db` | PostgreSQL 15 lưu dữ liệu trong volume `postgres_data`. |
| `redis` | Chuyển tác vụ cho Celery và chia sẻ thời gian chờ của các kết nối LLM. |
| `web` | Phục vụ Django và giao diện qua cổng 8000. |
| `worker` | Xử lý tác vụ nền như nhập dữ liệu hoặc chạy mô hình. |

Mở [localhost:8000](http://localhost:8000) khi `web` đã sẵn sàng. Dùng tài khoản demo `tv1`, `tv2` hoặc `tv3` với mật khẩu trong `DEMO_PASSWORD` của `.env`. Bản Docker dùng cơ sở dữ liệu và tệp cấu hình riêng. Các dự án đã tạo bằng bản Windows chạy trực tiếp sẽ không tự xuất hiện trong Docker.

## Kiểm tra và dừng

Dùng cửa sổ PowerShell thứ hai tại cùng thư mục để kiểm tra dịch vụ.

```powershell
docker compose ps
docker compose logs --tail 80 web worker
```

- Nếu cổng 8000 đã có chương trình sử dụng, đóng bản AnnotaFlow đang chạy trước khi mở lại.
- Nếu gợi ý chưa được xử lý, kiểm tra `worker` và `redis`. Thư mục trọng số [Transformer](../MODELS_VI.md) được gắn ở chế độ chỉ đọc cho cả `web` và `worker`.
- Nhấn **Ctrl+C** tại cửa sổ đang chạy Compose để dừng. Có thể dùng `docker compose stop` từ cửa sổ khác. Giữ các volume khi cần dùng lại dữ liệu.

Giữ kín `.env` và kiểm tra nội dung nhật ký trước khi chia sẻ. Xem [cấu hình nhà cung cấp](PROVIDER_SETTINGS_VI.md) nếu cần gọi LLM.
