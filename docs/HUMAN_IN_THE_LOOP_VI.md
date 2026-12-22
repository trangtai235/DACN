# Duyệt nhãn có người tham gia (HITL)

Dùng **Duyệt nhãn (HITL)** khi cần kiểm tra gợi ý và lưu quyết định của từng người. Nếu muốn tự đọc bình luận trước khi xem gợi ý, mở **Gán thủ công**.

## Mở đúng hàng đợi

1. Chọn dự án, vào **Dữ liệu** và mở nguồn cần gán. Kiểm tra tên video hoặc tệp tại **Nguồn dữ liệu**.
2. Trong **Duyệt nhãn (HITL)**, mở **Lượt hỗ trợ** để chọn lượt có sẵn. Nếu chưa có, người quản lý có thể [tạo lượt](AUTO_LABEL_VI.md).
3. Bấm **Hàng đợi** để mở một câu cụ thể. Với lượt có cả Local và LLM, dùng **Thống kê** để ưu tiên nhóm bất đồng, đồng thuận hoặc nhóm thiếu gợi ý.

Thanh tiến độ, hàng đợi và nút chuyển câu theo nguồn đang chọn. **Toàn dự án** mở phạm vi rộng hơn. Khi chuyển nguồn, mỗi nguồn giữ vị trí và bản nháp riêng trong phiên trình duyệt.

## Duyệt một bình luận

Đọc câu cần gán trước. Với lời đáp ngắn, mở bình luận cha và **Xem ngữ cảnh video** để xác định người viết đang nói về ai hoặc điều gì. Phần **Ngữ cảnh LLM đã nhận** hiển thị dữ liệu ứng dụng lưu cùng dự đoán. Thông tin video hiện tại có thể đã được cập nhật sau lần chạy.

| Thông báo | Cách hiểu |
|---|---|
| Hai mô hình đồng thuận | Hai dự đoán hợp lệ trùng nhãn. Người duyệt vẫn cần đọc và xác nhận. |
| Hai mô hình không đồng thuận | Mở **Chi tiết mô hình**, xem từng nhãn rồi tự quyết định. |
| Local đạt ngưỡng | Chế độ Local trước đã bỏ qua LLM ở câu này. |
| Thiếu gợi ý | Xem trạng thái từng nhánh. Có thể tự gán hoặc [xử lý lỗi kết nối](AUTO_LABEL_VI.md). |

Với mô hình BIO, điểm Local được tổng hợp từ điểm theo từ. Ví dụ, điểm 99% ở một câu không cho biết mô hình đúng bao nhiêu phần trăm trên toàn bộ video.

- **Lưu và chuyển câu.** Bấm nhãn hoặc phím số tương ứng từ 1 đến 9. Nút **Chọn nhãn** cạnh một dự đoán cũng lưu lựa chọn. Với bước chọn độc lập, ứng dụng ghi nhận lựa chọn ban đầu trước khi mở gợi ý.
- **Thêm ghi chú hoặc đánh dấu cụm từ.** Mở **Công cụ bổ sung** trước khi chọn nhãn. Chọn các từ, giữ Shift nếu cần chọn một dải, chọn loại nhãn và bấm **Gán cụm từ**. Dùng **Lưu tại đây** để ở lại câu hiện tại.
- **Chưa đủ căn cứ.** Chọn **Bỏ qua** hoặc mở **Xử lý khác** để yêu cầu thêm ngữ cảnh, ghi nhận chưa thể quyết định hay chuyển phân xử. Ghi lý do để người tiếp theo biết cần kiểm tra gì.
- **Sửa quyết định.** Dùng **Quay lại sửa** sau khi lưu hoặc mở lại câu trong hàng đợi. Phím ← và → di chuyển giữa các câu khi được phép.

Ở màn hình **Gán thủ công**, kiểm tra tùy chọn **Tự lưu & chuyển câu khi bấm nhãn**. Nếu đã tắt, bấm nhãn để chọn rồi dùng **Lưu & tiếp tục** sau khi xem lại.

## Khi có hai bản khác nhau

Một bình luận có thể xuất hiện trong nhiều lượt. Nếu vừa lưu nhãn ở lượt khác hoặc tab khác, hãy so sánh **Bản đã lưu** với **Bản nháp của bạn**.

| Lựa chọn | Kết quả trên màn hình |
|---|---|
| **Dùng bản đã lưu** | Nạp nhãn, ghi chú và cụm từ của bản đã lưu để kiểm tra. Nội dung nháp đang sửa sẽ được thay thế. |
| **Giữ bản nháp** | Giữ phần đang soạn và cập nhật phiên bản dùng cho lần lưu tiếp theo. |

Hai nút này chỉ chọn nội dung để xem lại. Muốn ghi thay đổi, kiểm tra nhãn và ghi chú rồi bấm lưu hoặc chọn nhãn. Nếu dữ liệu tiếp tục thay đổi trước khi lưu, ứng dụng sẽ kiểm tra lại.

Bản nháp được lưu trong phiên của tab hiện tại. Có thể tải lại trang hoặc quay về từ [Quản lý nhãn](LABEL_MANAGEMENT_VI.md). Hãy lưu quyết định cần giữ trước khi đóng tab. Nếu một nhãn đã ngừng dùng, chọn nhãn còn hoạt động trước khi xác nhận.

## Kết thúc và xuất kết quả

Sau câu cuối, màn hình tổng kết hiển thị số câu đã duyệt và phần còn lại. Có thể mở câu đã bỏ qua, xem câu chờ phân xử hoặc chọn **Xem nhãn đã lưu**. Khi đã hoàn tất, người quản lý có thể chọn **Xuất dữ liệu** hoặc **Đo hiệu quả** nếu lượt có LLM.

Trong **Kết quả & xuất**, kiểm tra nguồn và số dòng. Phân biệt dự đoán máy, nhãn người và nhãn đã phân xử (gold). Một xác nhận thông thường không tự tạo gold.

Người phân xử phải có quyền và chưa gán mẫu đó. Khi chốt nhãn cần ghi lý do. Việc xem nhãn của người khác được ghi nhận và ảnh hưởng đến điều kiện tham gia lượt kiểm tra độc lập. Quản lý có thể duyệt phản hồi để dùng làm ví dụ hoặc dữ liệu huấn luyện. Phản hồi đã sửa cần được duyệt lại và vẫn phải qua kiểm tra bộ nhãn, tranh chấp, trùng lặp và tập giữ riêng.

Xem thêm [kịch bản trình diễn](DEMO_SCRIPT_VI.md) và [cách đánh giá theo từng lượt](EXPERIMENT_PROTOCOL.md).
