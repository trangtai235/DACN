# Quy trình thực nghiệm và đối chiếu ngữ cảnh

Nhóm cần phân biệt ba câu hỏi. Thêm ngữ cảnh có làm LLM gán đúng hơn không? Người duyệt sửa được bao nhiêu dự đoán sai? Với cùng thời gian, ưu tiên câu bất đồng có hiệu quả hơn lấy ngẫu nhiên không? Mỗi câu hỏi cần một phép so sánh riêng.

## 1. Chuẩn bị dữ liệu và nhãn tham chiếu

1. Dùng một tập thử nhỏ để thống nhất quy tắc gán nhãn, thông số và cách đo thời gian. Tách tập này khỏi tập đánh giá cuối.
2. Chia dữ liệu theo nguồn hoặc video. Kiểm tra trùng sau khi chuẩn hóa Unicode NFC, chữ hoa thường và khoảng trắng. Nhóm cần đọc lại các câu gần giống nhau vì phép kiểm tra này có thể bỏ sót câu diễn đạt lại.
3. Trước khi sử dụng mẫu, quản lý chốt phân vùng bằng `POST /api/studio/collaboration/partition` với `project`, `comment_ids` và `role` thuộc `support`, `pilot`, `test` hoặc `reference`.
4. Hai người gán nhãn độc lập khi chưa xem gợi ý, người thứ ba phân xử các câu bất đồng. Ghi lại người thực hiện và căn cứ chọn nhãn. Nhập CSV có cột `id,label` qua `POST /api/references` **trước khi tạo cặp dự đoán**.
5. Giữ riêng nguồn đánh giá. Loại mẫu đang tranh chấp, dự đoán chưa duyệt, mẫu trùng câu cần gán và dữ liệu test hoặc tham chiếu khỏi tập ví dụ. Kiểm tra lịch sử dùng ví dụ trước khi chia lại tập.

`Annotation` lưu lựa chọn của từng người, `GoldAnnotation` lưu nhãn phân xử và `ReferenceLabel` là nhãn dùng để chấm trong thực nghiệm. Ghi rõ loại nhãn sử dụng và mức độ độc lập của người gán.

Khi dùng màn hình **Nhãn tham chiếu**, nhóm phân công ba người khác nhau. Hai người chấm chưa từng xem dự đoán hoặc nhãn cũ của các mẫu được chọn. Sau khi cả hai nộp đủ phiếu, người thứ ba xử lý các câu bất đồng và kiểm tra ngẫu nhiên 10% số câu đồng thuận, làm tròn lên. Hệ thống tính tỷ lệ đồng thuận và Cohen’s κ từ hai phiếu ban đầu.

Ưu tiên người phân xử chưa xem kết quả. Nếu nhóm chọn quản lý đã xem gợi ý AI hoặc nhãn cũ, người đó phải xác nhận và ghi lý do cho từng quyết định. Màn hình kết quả và trang **Tổng quan** trong Excel ghi nhận nguy cơ thiên lệch ở nhãn cuối cùng. Khi trình bày, nhóm nên nêu rõ giới hạn này vì các chỉ số đánh giá mô hình được tính theo nhãn đã chốt.

## 2. So sánh hai lượt LLM

Trước khi chạy, kiểm tra quyền sử dụng dữ liệu và hạn mức API. Cả hai lượt có thể phát sinh phí. Giữ nguyên danh sách ID bình luận, nội dung, thông tin nguồn, bộ nhãn, hướng dẫn, kết nối và phiên bản mô hình.

1. Vào **Gán nhãn sơ bộ**, giữ **Chuyển cho người duyệt (HITL)** hoặc chọn **Tạo lượt** từ **Duyệt nhãn (HITL)**. Chọn **Chỉ LLM** và tắt ví dụ đã duyệt (`few_shot`) ở cả hai lượt.
2. Chọn một hàng trong bảng dưới đây. Tạo lượt A, ghi ID rồi tạo lượt B trên cùng tập câu. Kiểm tra bộ lọc nếu đã duyệt một số câu ở A.
3. Trong từng lượt, mở cùng một bình luận và xem **Ngữ cảnh LLM đã nhận**. Ghi lại ID lượt, ID dự đoán và các trường có giá trị. Ứng dụng lưu bản chụp dữ liệu đã chuẩn bị cho yêu cầu. Bản chụp này không cho biết nhà cung cấp đã xử lý từng trường ra sao.
4. Mở **Hiệu quả ngữ cảnh**, chọn đúng thứ tự **Lượt A**, **Lượt B**, bấm **Xem kết quả** rồi **Tải JSON**. Kiểm tra quyền xuất và tình trạng chấm mù trước khi chia sẻ tệp. Tệp có thể chứa đoạn trích bình luận.

| Câu hỏi | Lượt A | Lượt B |
|---|---|---|
| Thêm ngữ cảnh YouTube có tác dụng gì? | Tắt **Thêm ngữ cảnh YouTube**. | Bật, chọn **Tiêu đề + Mô tả + Bình luận cha**. |
| Riêng bình luận cha có tác dụng gì? | Chọn **Tiêu đề + Mô tả**. | Giữ hai trường đó và thêm **Bình luận cha**. Ưu tiên tập câu trả lời. |

Ba trường lần lượt là `video_title`, `video_description` và `parent_comment`. Tên kênh có thể đi kèm thông tin video. Hệ thống bỏ qua trường thiếu. Để đo riêng tác động của bình luận cha, kiểm tra cả số câu thực sự có nội dung cha ở B.

### Khi nguồn YouTube cũ thiếu mô tả

Chỉ bổ sung dữ liệu **trước cả hai lượt**. Ví dụ dưới đây dành cho bản Windows. Thay `123` và `456` bằng ID dự án và nguồn. Lệnh dùng khóa YouTube của chủ dự án hoặc khóa trên máy chủ, tiêu hao hạn mức và cập nhật thông tin nguồn nếu chưa có trường `description`. Các dự đoán đã lưu giữ nguyên bản chụp cũ.

```powershell
$env:ANNOTAFLOW_ENV_FILE = Join-Path (Get-Location) '.env.local'
.\.venv\Scripts\python.exe backend/manage.py refresh_youtube_metadata --project 123 --source 456
```

## 3. Đọc kết quả đối chiếu

Có thể lấy báo cáo qua `GET /api/studio/collaboration/report?project=P&runs=A,B&bootstrap=1`. Thay P, A và B bằng ID thực tế. Kiểm tra `schema_sha256` và chọn phần tử trong `pairwise_api_comparison` có đúng `run_id_a` và `run_id_b`.

| Nội dung cần báo cáo | Trường cần đọc |
|---|---|
| Hai lượt khác nhau ở đâu? | Kiểm tra `context_config_a` và `context_config_b` gồm `use_context`, `context_fields`, `few_shot` và `prompt_version`. Đối chiếu `same_api_config` và `model_versions_a`, `model_versions_b`. |
| Có bao nhiêu dự đoán hợp lệ? | Với từng `run_id` trong `conditions`, chọn `branch="api"` và ghi `population`, `valid`, `coverage`. Nêu riêng số lỗi và câu thiếu dự đoán. |
| Bao nhiêu câu đổi nhãn? | `common_valid_n` đếm các cặp API hợp lệ trùng cả `comment_id` và `text_hash`. `changed_count` đếm số lần đổi nhãn. `sample_changes` liệt kê tối đa 20 ví dụ. |
| Kết quả tốt hơn hay kém đi? | Ghi `scored_n`, số câu A sai B đúng (`fixed`), A đúng B sai (`harmed`) và chênh lệch `net_gain`. Xem `api_paired_scores` để lấy Macro-F1 của A, B và hiệu B trừ A. |
| So nhiều điều kiện trên cùng mẫu | Dùng `strict_paired_metrics.macro_f1` và `strict_paired_n` trong từng hàng `conditions`. Kiểm tra danh sách `strict_paired_ids`. Tập này có thể nhỏ hơn tập giao của hai nhánh API. |
| Chi phí và thời gian | `input_tokens_a`, `input_tokens_b` và `input_token_delta_pct` tính trên tập giao hợp lệ. `conditions[].avg_latency_ms` tính trên các dự đoán thành công riêng của từng lượt. |

Với lời nhắc ngữ cảnh phiên bản `project-sentence-context-v2`, cần đối chiếu cả cấu hình và bản chụp từng câu. Với lượt cũ, `null` có thể biểu thị thiếu thông tin, còn `context_fields: []` là danh sách rỗng đã lưu.

Trong `candidate_parent_comment`, lượt B được chia thành bốn nhóm. `sent` có nội dung cha, `requested_missing` đã chọn trường nhưng thiếu dữ liệu, `not_requested` không chọn trường và `unknown` thiếu thông tin để xác định. Có thể kiểm tra cách phân nhóm trong [mã tạo báo cáo](../backend/studio/services/experiment_reports.py) và [bài kiểm thử ngữ cảnh](../backend/tests/test_youtube_context.py).

**Nếu chưa có nhãn tham chiếu**, ghi số câu hợp lệ, số câu đổi nhãn, token và thời gian. Ghi “chưa đo” cho các chỉ số cần biết đúng sai. Nếu chỉ có một phần được chấm, luôn nêu số mẫu bên cạnh điểm. Yêu cầu bị lỗi và thiếu thông tin sử dụng vẫn có thể phát sinh phí.

Khi bật bootstrap, báo cáo lấy mẫu lại theo cụm video hoặc nguồn, dùng seed 42. Mỗi điều kiện dùng 200 lần lấy mẫu, [chênh lệch Macro-F1 của hai lượt](../backend/studio/services/paired_scores.py) dùng 1.000 lần. Cần ít nhất 5 cụm và 20 mẫu có tham chiếu để tính khoảng 95%. Các ngưỡng này chưa bảo đảm tập mẫu đại diện.

## 4. Đánh giá mô hình và người duyệt

- **Local và LLM.** Giữ cố định phiên bản, trọng số và bộ nhãn. Với chế độ Local trước, LLM chỉ xử lý một phần câu được chọn theo ngưỡng. Muốn so trực tiếp, cho hai mô hình chạy trên cùng tập câu. Tách điểm [F1 theo đoạn của ViHOS](HUONG_DAN_TICH_HOP_DATASET_VA_MINH_CHUNG_TRAIN.md) khỏi Macro-F1 theo câu.
- **Ví dụ đã duyệt.** So hai lượt bật và tắt ví dụ với cùng ngữ cảnh, lưu ID, phiên bản và mã băm của ví dụ. Khi huấn luyện theo đợt, dùng tập validation để chọn mô hình, giữ bản cũ để khôi phục. Nếu đã điều chỉnh theo kết quả test, cần một tập đánh giá cuối khác.
- **Người duyệt.** Ghi lựa chọn độc lập trước khi mở gợi ý, thời điểm xem, quyết định cuối và lý do thay đổi. Kiểm tra cả nhóm hai mô hình đồng thuận. `review_impact` lấy quyết định xác nhận đầu tiên phù hợp trên mỗi câu, với điều kiện người duyệt đã xem đúng dự đoán API khi lưu. Việc mở gợi ý sau khi lưu không làm thay đổi quyết định trước đó.

## 5. Kiểm tra theo ngân sách thời gian

`ReviewRun` giữ cố định tập câu, nhãn ban đầu, hai dự đoán, bộ nhãn và phiên bản quyết định. Kết quả kiểm tra được lưu riêng. Người kiểm tra phải khác người gán đầu và chưa gán hay xem gợi ý trên mẫu đó. Người phân xử khác cả hai người. Ghi rõ trường hợp thành viên kiêm nhiệm và những lần xem thông tin ngoài ứng dụng.

Với `local_api`, P0 chọn ngẫu nhiên, P1 ưu tiên bất đồng, P2 ưu tiên bốn câu bất đồng rồi thăm dò một câu đồng thuận nếu còn mẫu. P3 dùng thông tin ban đầu và số lần đổi nhãn trên giây, cập nhật sau mỗi năm mẫu. Các cách chọn này không đọc nhãn tham chiếu. Các nhóm A/B/C/D của `legacy_ai_human` có ý nghĩa riêng trong lịch sử.

Ứng dụng gửi tín hiệu hoạt động mỗi 10 giây. Máy chủ tính tối đa 20 giây hoạt động giữa hai mốc. Tab ẩn sẽ tạm dừng, khi quay lại cần bấm **Tiếp tục**. Mất mạng có thể làm sai lệch thời gian. Ghi riêng thời gian quyết định ban đầu, kiểm tra, chờ, phân xử và vượt ngân sách. Hết giờ, hệ thống dừng cấp việc mới và vẫn nhận kết quả của việc đã giao.

Dùng `GET /api/studio/budget/runs/R/report?download=1` để chấm toàn bộ mẫu có tham chiếu. Câu chưa hoàn thành giữ nhãn đầu. Báo cáo độ phủ tham chiếu, Macro-F1, kết quả từng lớp, ma trận nhầm lẫn, số câu sửa đúng, số câu làm sai, số còn chờ và tỷ lệ hai mô hình cùng sai trong nhóm đồng thuận.

Chỉ thêm `&replay=1&seeds=7,42,103` khi đã quan sát kết quả thực của con người trên toàn bộ tập câu. Chạy lại với các seed khác nhau vẫn sử dụng cùng lịch sử. Lưu bảng phân công, thứ tự thực hiện, độ khó, nhật ký và cấu hình cùng báo cáo để nhóm có thể kiểm tra lại.

Tài liệu tham khảo trong hồ sơ đồ án gồm [AnnotaHub](https://github.com/vdhong/AnnotaHub) và [bài báo trên SoftwareX](https://doi.org/10.1016/j.softx.2026.103072).
