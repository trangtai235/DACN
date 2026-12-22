# Kiến trúc AnnotaFlow

## Từ trình duyệt đến cơ sở dữ liệu

Khi mở ứng dụng trên Windows, `RUN_NATIVE_WINDOWS.bat` khởi động Django và mở trình duyệt. Giao diện lấy dữ liệu ban đầu qua `GET /api/bootstrap?compact=1` rồi tải thêm khi người dùng mở từng màn hình. Django kiểm tra phiên đăng nhập, quyền trong dự án và dữ liệu gửi lên trước khi ghi vào PostgreSQL.

| Thành phần | Trách nhiệm |
|---|---|
| `frontend/src/app.js`, `core/navigation.js` và `features/` trong `frontend/src/` | Điều hướng, hiển thị dữ liệu và xử lý thao tác trên từng màn hình. |
| `backend/core/` | Quản lý dự án, nguồn, bình luận, công việc chạy nền và nhật ký. |
| `backend/studio/api/` và `backend/studio/services/` | Xử lý bộ nhãn, gợi ý, quyết định của người duyệt, báo cáo và xuất tệp. |
| `backend/integrations/` | Quản lý kết nối theo dự án, mã hóa khóa và gọi nhà cung cấp LLM. |
| `backend/experiments/` và `backend/reviewing/` | Huấn luyện, đánh giá, lấy mẫu theo ngân sách và phân xử. |

Sửa giao diện ở `frontend/` rồi dùng `scripts/build_frontend.py` để tạo `dist/`. Khi mở riêng bản tĩnh, trình duyệt dùng dữ liệu minh họa. Muốn thử đăng nhập, lưu nhãn và chạy mô hình trên dữ liệu thật, cần kết nối với Django.

## Một bình luận đi qua hệ thống như thế nào?

1. Khi nhập dữ liệu, `Comment` lưu nội dung gốc, nguồn, ngữ cảnh và thông tin liên quan. Người dùng có thể vào **Gán thủ công** ngay từ bước này.
2. Với lượt có người duyệt, `AutoLabelRun` giữ cấu hình và phiên bản bộ nhãn (`LabelSchema`). Mỗi `PredictionPair` giữ nội dung tại thời điểm tạo lượt, trạng thái từng nhánh và liên kết đến đúng bản ghi `Prediction` của Local và LLM.
3. Khi cả hai nhánh có nhãn câu hợp lệ, hệ thống so sánh hai nhãn. Nếu một nhánh lỗi, thiếu cấu hình hoặc bị bỏ qua theo ngưỡng Local, người duyệt vẫn có thể xem kết quả còn lại. Các vị trí từ do Local đánh dấu được lưu riêng.
4. `PairDecision` ghi nhận lựa chọn ban đầu, gợi ý đã xem, thời gian và lịch sử quyết định theo người và cặp dự đoán. Khi xác nhận, hệ thống cập nhật `Annotation` của người đó trên bình luận và ghi `AnnotationEvent`.
5. Nếu có tranh chấp, người có quyền phân xử ghi lý do và chốt `GoldAnnotation`. Khi xuất nhãn thông thường, hệ thống ưu tiên nhãn đã phân xử. Dự đoán máy được xuất riêng.

Lượt gán sơ bộ chạy độc lập lưu kết quả trong `AutoLabelResult`. Khi đọc dữ liệu cũ, cần kiểm tra cả loại lượt và bộ nhãn vì một số lượt trước đây có `schema=null`.

## Vì sao cùng một câu có thể có hai phiên bản nhãn?

Hai lượt hỗ trợ có thể chứa cùng một bình luận. Mỗi lượt có quyết định riêng, còn nhãn của một người trên bình luận đó được dùng chung. Vì vậy khi lưu, máy chủ khóa và kiểm tra phiên bản của cả nhãn lẫn quyết định. Nếu một phiên khác vừa sửa, ứng dụng giữ bản nháp để người dùng đối chiếu và tự chọn nội dung cần lưu.

Bản nháp nằm trong `sessionStorage` của tab, gắn với người dùng và phạm vi làm việc. Xem [cách giải quyết xung đột](HUMAN_IN_THE_LOOP_VI.md). Khi quản lý thay đổi bộ nhãn, dự đoán cũ vẫn giữ định nghĩa lúc chạy. Nhãn đã ngừng sử dụng vẫn có thể xuất hiện trong lịch sử.

## Kiểm tra ngữ cảnh và phản hồi

- `PredictionPair.text_hash` được tính từ `text_hash(c.text, c.context)` cho cả lượt bật và tắt ngữ cảnh. Khi đối chiếu, dùng thêm ID bình luận. Mã băm này không cho biết LLM đã nhận trường nào.
- `branches.api.context_snapshot` lưu các trường đã chuẩn bị cho nhánh API. Với dự đoán đã ghi, xem `Prediction.config_snapshot` để kiểm tra phiên bản lời nhắc và ngữ cảnh. Xem [quy trình so sánh hai lượt](EXPERIMENT_PROTOCOL.md).
- Quản lý chọn phản hồi qua `FeedbackApproval`. Hệ thống kiểm tra phiên bản nhãn, tranh chấp, nguồn dữ liệu, nội dung trùng và tập giữ riêng (`DataPartition`, `ReferenceLabel`) trước khi chọn ví dụ. Danh sách ví dụ được lưu cùng lượt.
- `FeedbackDataset` ghi lại mẫu, cách chia tập, seed và mã kiểm tra. Mô hình ứng viên được so với bản đang dùng trên cùng tập validation. Quản lý quyết định có đổi phiên bản hay không.
- `ReviewRun` lưu riêng nhãn đầu và kết quả kiểm tra theo ngân sách. `reviewing/paired.py` xử lý nhóm Local–LLM. Khi đọc lượt cũ, giữ nguyên ý nghĩa của `legacy_ai_human`.

## Vận hành và lưu trữ

Bản Windows chạy công việc nền bằng luồng xử lý trong ứng dụng. Bản Docker có thể dùng Celery và Redis. Công việc dài lưu tiến độ theo từng phần. Khi tiếp tục, cần kiểm tra phiên bản mô hình, kết nối và bộ nhãn. Một yêu cầu đã đến nhà cung cấp có thể phát sinh phí dù ứng dụng chưa kịp lưu phản hồi.

Sao lưu PostgreSQL bằng `pg_dump` và cất riêng các tệp cần thiết trong `backend/private_data/`, trọng số và khóa cấu hình. Phiên bản dữ liệu trong giao diện chỉ lưu trạng thái lớp nhãn. Giữ `DJANGO_SECRET_KEY` ổn định để đọc các khóa đã mã hóa. Xem [hướng dẫn cài đặt](../QUICKSTART_VI.md) và [cách bổ sung chức năng](EXTENDING.md).
