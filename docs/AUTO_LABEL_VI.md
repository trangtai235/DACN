# Gán nhãn sơ bộ

Từ **Dữ liệu**, kiểm tra đúng video hoặc tệp đã nhập. Vào **Gán nhãn sơ bộ** và chọn **Bắt đầu gán nhãn**. Nếu đang ở **Duyệt nhãn (HITL)**, có thể bấm **Tạo lượt** ngay tại đó.

## Tạo lượt có người duyệt

1. **Dữ liệu** — Chọn nguồn và giữ tùy chọn **Chuyển cho người duyệt (HITL)** nếu xuất phát từ trang gán sơ bộ. Có thể lọc các câu chưa có nhãn người hoặc nhãn đã chốt và giới hạn tối đa 2.000 câu mỗi lượt. Nên thử trước vài câu khi dùng kết nối mới.
2. **Mô hình** — Chọn chế độ trong bảng bên dưới. Kiểm tra mô hình Local và kết nối LLM của đúng dự án. Bộ ViHOS dùng hai nhãn `TOXIC` và `NON_TOXIC`.
3. **Ngữ cảnh** — Nếu dùng LLM, chọn trường gửi kèm và xem trước câu đầu tiên. Có thể thêm tối đa bốn ví dụ đã duyệt. Khi [đo tác động của ngữ cảnh](EXPERIMENT_PROTOCOL.md), tắt ví dụ ở cả hai lượt.
4. **Xác nhận** — Đọc lại nguồn, số câu và nhà cung cấp rồi chọn **Bắt đầu**. Khi gọi API thật, nhà cung cấp nhận nội dung đã chọn và có thể tính phí.

| Chế độ | Cách xử lý |
|---|---|
| Chỉ Local | Chạy trên máy. Phù hợp khi cần giữ bình luận trong hệ thống. |
| Chỉ LLM | Gửi từng bình luận trong phạm vi đã chọn tới kết nối API. |
| Song song · Local + LLM | Cả hai mô hình xử lý cùng tập câu. Có thể ưu tiên duyệt các trường hợp bất đồng. |
| Local trước · LLM khi cần | Chỉ gọi LLM khi điểm Local dưới ngưỡng, thiếu điểm hoặc Local gặp lỗi. |
| Gán thủ công | Mở màn hình tự gán nhãn cho nguồn đã chọn. |

Các chế độ khả dụng phụ thuộc vào cấu hình dự án. Khi Local đạt ngưỡng và hệ thống bỏ qua LLM, câu đó chỉ có một dự đoán. Chỉ tính đồng thuận khi cả hai bên đều có nhãn hợp lệ.

## Theo dõi tiến độ

Trong khi chờ, chọn **Chạy nền** nếu cần làm việc khác. Khi có đủ kết quả, màn hình duyệt mở để người dùng kiểm tra từng câu. Nếu một nhánh gặp lỗi, có thể duyệt các câu đã có gợi ý, tự gán hoặc thử lại phần còn thiếu.

| Hiện tượng | Cách xử lý |
|---|---|
| LLM trả về 401 | Kiểm tra đúng nhà cung cấp, khóa và quyền dùng mô hình ở [Mô hình & API](PROVIDER_SETTINGS_VI.md). Lượt chạy chưa tự dừng ở lỗi 401 đầu tiên. |
| LLM trả về 429 | Lượt HITL tạm dừng gửi qua kết nối bị giới hạn. Chờ hết đếm ngược rồi bấm **Thử lại LLM API**. |
| Cấu hình API, trọng số hoặc bộ nhãn đã đổi | Kiểm tra tính tương thích và tạo lượt mới. Lượt cũ giữ cấu hình ban đầu. |
| Đang xử lý thì đóng ứng dụng | Mở lại nguồn, kiểm tra tiến độ và chọn **Tiếp tục tạo gợi ý** nếu có. |

Bản Windows mặc định giãn cách các yêu cầu LLM từ xa ít nhất một giây trên mỗi kết nối. Có thể tăng `LLM_REQUEST_INTERVAL` trong `.env.local` hoặc `.env` của Docker rồi khởi động lại. Với lỗi 429, hệ thống dùng `Retry-After` và mặc định chờ 60 giây khi thiếu thông tin. Hệ thống không tự gửi lại yêu cầu đó.

## Khi chỉ cần xuất dự đoán

Bỏ chọn **Chuyển cho người duyệt (HITL)** ở bước đầu để tạo lượt tự động riêng. Chế độ này cần Local, xử lý cả phạm vi đã chọn và có thể gọi thêm LLM nếu dự án có kết nối đang hoạt động. Kiểm tra phần xác nhận trước khi chạy.

Các lượt riêng nằm bên dưới trang gán sơ bộ. Xem số dự đoán thành công của từng nhánh, lọc những câu khác nhãn hoặc chọn **Tải kết quả CSV**. Thời gian xử lý từng nhánh phụ thuộc vào số câu hoàn thành. Chỉ so tổng thời gian khi hai nhánh đã chạy trên cùng tập câu.

Ứng dụng giữ kết quả đã ghi khi tiếp tục tác vụ. Nếu nhà cung cấp đã xử lý một yêu cầu nhưng ứng dụng chưa kịp lưu phản hồi trước khi dừng, việc chạy lại câu đó có thể phát sinh phí. Xem [hướng dẫn duyệt](HUMAN_IN_THE_LOOP_VI.md) để xuất quyết định của người gán.
