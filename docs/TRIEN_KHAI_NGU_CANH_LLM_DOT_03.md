# Bàn giao triển khai ngữ cảnh YouTube cho LLM — 05/12/2026

Đã triển khai trọn Phần II, Task 1–6 của
[kế hoạch gốc](KE_HOACH_NGU_CANH_LLM_VA_BAO_CAO_DOT_03.md).
Kế hoạch được giữ nguyên nội dung, khớp SHA-256 với bản đính kèm:
`eb70658f80a2ae8a4f265e18573f94ecc8b26600aad3b302f7193c70ce27521d`.

## Phạm vi đã hoàn tất

| Task | Kết quả và mã nguồn |
|---|---|
| 1 | `backend/core/services/youtube_context.py`: chuẩn hóa NFC, bỏ URL/email/dòng rác, giới hạn tiêu đề 150, mô tả 450, bình luận cha 300 ký tự; chọn trường để ablation. `core/jobs/youtube.py` lưu mô tả gốc tối đa 2.000 ký tự và mô tả sạch, giữ metadata khác và liên kết cha/con. Command `refresh_youtube_metadata` bổ sung nguồn cũ. |
| 2 | `backend/integrations/providers/base.py`: tách hướng dẫn/ví dụ, ngữ cảnh tham khảo và bình luận mục tiêu. Chỉ whitelist `text`/`label` của ví dụ và 4 trường ngữ cảnh; JSON-quote giá trị để nội dung xuống dòng không giả mạo khối prompt. Có rào chắn không thực thi chỉ dẫn từ ngữ cảnh. |
| 3 | `studio/services/collaboration.py`, `studio/api/automatic.py`, `core/jobs/auto_label.py`: bật/tắt ngữ cảnh, snapshot lúc tạo lượt, bảo toàn khi tiếp tục/retry, ghi cấu hình vào prediction. `studio/api/collaboration.py` trả metadata video và chế độ đã dùng, giữ điều kiện che dự đoán trước exposure. |
| 4 | `studio/services/experiment_reports.py`: giữ tên condition cũ, thêm `api-context`/`api-fewshot-context`, input/output token và latency trung bình; xuất `pairwise_api_comparison` cho mọi cặp API có kết quả. |
| 5 | Checkbox mặc định bật ở cả hai màn tạo lượt; payload luôn gửi boolean, selector hiển thị chế độ ngữ cảnh; thẻ bình luận có phần thu gọn video được escape, chi tiết LLM hiển thị chế độ đã dùng. Đã build từ `frontend/src/` sang `dist/`. |
| 6 | `backend/tests/test_youtube_context.py`: 13 test mới về làm sạch, chọn trường, prompt, collector, snapshot/resume, metadata/exposure, A/B có/thiếu tham chiếu, lỗi từng phần/hash khác, tương thích backend cũ và command backfill. |

## Bốn ràng buộc bất biến

1. Backend mặc định `use_context=False`; UI mặc định checked. Giữ nguyên
   `PROMPT_VERSION='project-sentence-fewshot-v1'` và tên `api-fewshot-retrieval`
   khi chưa bật ngữ cảnh. Chế độ bật dùng `project-sentence-context-v2`.
2. Giữ đúng `PredictionPair.text_hash = text_hash(c.text, c.context)` ở cả
   hai chế độ. `options` lưu cờ/trường/version; nhánh API lưu `context_snapshot`;
   `Prediction.config_snapshot` lưu ngữ cảnh và ví dụ với đủ provenance nội bộ.
3. Không sửa Fernet, `validate_endpoint`, `project_for`, `mutation_guard`,
   `in_blind`, `.env.local`, database làm việc hay checkpoint Transformer.
   Command cập nhật metadata cũng kiểm tra quyền và trạng thái khóa dự án.
   Không gọi YouTube/LLM thật trong tests.
4. Tận dụng JSONField sẵn có, không thêm migration. Lịch sử Git được nối bằng
   commit mới, không rewrite hoặc force-push.

## Cách sử dụng

Khởi động lại backend bằng `RUN_NATIVE_WINDOWS.bat` sau khi cập nhật mã.
Tại **Gán nhãn tự động** hoặc **Duyệt nhãn · HITL → Tạo lượt hỗ trợ gán nhãn**,
checkbox ngữ cảnh mặc định bật. Bỏ chọn để tạo lượt đối chứng trên cùng nguồn.
Ở thẻ bình luận, mở **Xem ngữ cảnh video** để đọc tiêu đề/kênh/mô tả;
bình luận cha có khối thu gọn riêng. Metadata đang hiển thị là nguồn hiện tại;
snapshot chính xác đã gửi LLM nằm trong trace của prediction sau khi được phép xem.

Để bổ sung mô tả cho nguồn YouTube cũ, chạy có chủ đích (thay ID ví dụ):

```powershell
.venv\Scripts\python.exe backend\manage.py refresh_youtube_metadata --project 123 --source 456
```

Command sử dụng API key của chủ dự án trong UserProfile, fallback sang cấu hình
máy chủ, chỉ cập nhật nguồn thiếu khóa `description`. Có thể bỏ một hoặc cả hai
bộ lọc để mở rộng phạm vi. Command gọi YouTube thật, tiêu thụ quota; không sửa
Comment/Annotation/Prediction. Bản bàn giao chỉ kiểm thử command bằng mock,
chưa thực hiện backfill trên dữ liệu làm việc.

Đối chứng C1/C2: dùng cùng tập `comment_ids` hoặc cùng nguồn không thay đổi,
cùng schema và kết nối/model API; tắt few-shot ở cả hai lượt. Backend hỗ trợ
`context_fields` là danh sách con của `video_title`, `video_description`,
`parent_comment` (mặc định đủ ba; `[]` không kèm trường nào).
Chạy lượt C1 với `use_context=false`, lượt C2 với `use_context=true`.
Không sửa cấu hình provider, metadata nguồn hay dữ liệu giữa hai lượt.

Xuất JSON qua **Cấu hình, phản hồi và báo cáo → Xuất so sánh theo ID**,
nhập ID lượt theo thứ tự **C1,C2**. Trong mỗi cặp, A/B theo thứ tự ID truyền vào:
`run_id_a` là baseline, `run_id_b` là candidate. Ghép trên cùng `(comment_id,
text_hash)` và chỉ dùng những kết quả API thành công ở cả hai lượt.

- `conditions`: coverage, Accuracy/P/R/Macro-F1 khi có ReferenceLabel,
  input/output tokens, latency và chi phí ước tính từ giá cấu hình.
- `strict_paired_ids`/`strict_paired_metrics`: chỉ số trên giao thành công của
  mọi điều kiện có dữ liệu, cùng nhãn chuẩn hợp lệ.
- `pairwise_api_comparison`: `common_valid_n`, `scored_n`, `changed_count`,
  `fixed`, `harmed`, `net_gain`, token của hai lượt và tối đa 20 ví dụ đổi nhãn.
  `outcome` phân biệt fixed/harmed/still_wrong/unreferenced.
- Chưa có nhãn chuẩn: `metrics`, `fixed`, `harmed`, `net_gain` là `null`.
  Token baseline bằng 0: phần trăm tăng token là `null` để tránh chia cho 0.
  Chỉ số token của cặp tính trên cùng giao ID, còn tổng từng condition tính
  trên toàn bộ kết quả thành công của condition đó.

## Kết quả xác minh

Đủ sáu lệnh trong mục 8.2 đã đạt:

```powershell
.venv\Scripts\python.exe scripts\build_frontend.py
.venv\Scripts\python.exe backend\manage.py makemigrations --check --dry-run --settings=config.settings_test
.venv\Scripts\python.exe backend\manage.py check --settings=config.settings_test
.venv\Scripts\python.exe backend\manage.py test tests --settings=config.settings_test --noinput --verbosity 1
npm run check
npm run test:exports
```

Kết quả: **174 tests OK (161 + 13)** trong 69,509 giây, không skip;
**No changes detected**, **System check identified no issues**,
**70 module source/build**, **16 converter**. Kiểm thử Django sử dụng SQLite
cách ly; API/YouTube/LLM được mock. Suite còn chạy browser/HITL, quản lý nhãn,
phạm vi video, khởi động và vòng đời Chrome.

Trên máy Windows này, để chạy cả các test tùy chọn, cấu hình trước:

```powershell
$env:ANNOTAFLOW_PLAYWRIGHT_MODULE = 'C:\Users\taitr\AppData\Local\npm-cache\_npx\e41f203b7505f1fb\node_modules\playwright-core'
$env:ANNOTAFLOW_BROWSER_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:ANNOTAFLOW_NATIVE_LIFECYCLE_TESTS = '1'
```

Các đường dẫn này phụ thuộc máy; cần trỏ đến Playwright/Chrome đã cài.
Node và test fixture Temp phải được phép tạo tiến trình/ghi tệp.
Log đầy đủ tại `backend/private_data/verification/django-youtube-context-full.log`
(giữ local theo `.gitignore`). [VERIFICATION.md](VERIFICATION.md) ghi kết quả tổng hợp.

## Giới hạn thực nghiệm

Các số Fixed=2, Harmed=1, Net Gain=1 trong test là fixture để xác minh công thức,
không phải kết quả nghiên cứu. Chưa chạy C0/C1/C2 với LLM thật hay gán nhãn chuẩn
trên tập YouTube của nhóm. Rào chắn prompt giúp phân tách dữ liệu và chỉ dẫn,
không bảo đảm loại bỏ mọi prompt injection hay mọi lỗi phân loại của nhà cung cấp.
Số liệu chất lượng trong báo cáo đợt 03 cần lấy từ lượt chạy thật trên nhãn chuẩn
độc lập; không suy ra GoldAnnotation từ đồng thuận máy.
