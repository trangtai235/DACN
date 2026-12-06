# Bàn giao báo cáo đối chiếu ngữ cảnh YouTube — 06/12/2026

Tài gửi nhóm DACN. Phạm vi là báo cáo ghép cặp của lượt phối hợp HITL theo mục 3 của `YEU_CAU_TRIEN_KHAI_NGU_CANH (1).md`. Hai tài liệu Đợt 03 mô tả phần nền đã triển khai và quy trình thực nghiệm của nhóm. [Kế hoạch Đợt 03](KE_HOACH_NGU_CANH_LLM_VA_BAO_CAO_DOT_03.md) · [Bàn giao ban đầu](TRIEN_KHAI_NGU_CANH_LLM_DOT_03.md)

## Thay đổi so với `ed1bd0a`

Trước khi sửa, `HEAD` là `ed1bd0a` trên nhánh `feat/annotaflow-ui-youtube-dot-03`, trùng mốc `origin/feat/annotaflow-ui-youtube-dot-03` đang lưu ở máy, và cây làm việc sạch. Mốc này đã thu thập ngữ cảnh, đóng băng đầu vào, ghép `(comment_id, text_hash)`, xác định quyền xuất và giữ thứ tự ID từ endpoint. Cấu hình ngữ cảnh nằm trong `conditions`, còn mỗi cặp chỉ có tên điều kiện và số liệu tổng.

- `pairwise_api_comparison` thêm `context_config_a` và `context_config_b`. Mỗi khối đọc `use_context`, `context_fields`, `few_shot` và `prompt_version` từ `AutoLabelRun.options`. Giá trị `null` đánh dấu metadata thiếu, còn `context_fields: []` là danh sách rỗng đã lưu.
- `candidate_parent_comment` chia toàn bộ giao dự đoán API thành công của cặp theo bản chụp phía B. Báo cáo ưu tiên `Prediction.config_snapshot.context_snapshot`, rồi dùng bản chụp API của pair tương ứng. Với dự đoán được sao chép sang lượt tiếp tục, báo cáo đối chiếu pair gốc trước khi dùng bản chụp của nhánh.
- Một lần phân loại kết quả cung cấp số liệu cho từng nhóm và toàn cặp. Các trường cũ, phép ghép, quyền dự án và chặn xuất khi đang chấm mù giữ nguyên. Phần thay đổi dùng các trường JSON sẵn có và dùng màn tải JSON hiện hành. [Mã báo cáo](../backend/studio/services/experiment_reports.py) · [Endpoint](../backend/studio/api/collaboration.py)

Mã đang ở cây làm việc trên mốc `ed1bd0a`. Dùng `git diff ed1bd0a -- backend/studio/services/experiment_reports.py backend/tests/test_youtube_context.py` để xem diff mã và test. Tài liệu bàn giao này được thêm riêng trong `docs/`.

## Bảng minh chứng

Các test trong bảng đọc qua `GET /api/studio/collaboration/report` với dữ liệu giả lập. [Mã kiểm thử](../backend/tests/test_youtube_context.py)

| Yêu cầu | File/hàm đã sửa | Test minh chứng | Kết quả thực chạy |
|---|---|---|---|
| ID 101 có câu cha và sửa đúng. ID 102 chỉ có tiêu đề và bị đoán sai. Metadata nguồn và câu cha được sửa sau dự đoán. | `experiment_reports.py` · `saved_context_snapshot`, `candidate_parent_comment_group`, `pairwise_api_comparison` | `test_report_parent_101_and_102_uses_frozen_prediction_after_metadata_changes` | Đạt. ID 101 vào `sent` với `fixed=1`. ID 102 vào `requested_missing` với `harmed=1`. Kết quả cặp vẫn giống sau cập nhật nguồn. |
| ID 103 còn câu cha ở nguồn, ứng viên chọn tiêu đề/mô tả. Phân biệt hai `api-context`, danh sách rỗng và chiều A/B. | `experiment_reports.py` · `context_config`, `candidate_parent_comment_group`, `pairwise_api_comparison` | `test_report_parent_103_distinguishes_api_context_variants_and_reverse_order` và ca đảo C2/C1 trong `test_paired_runs_with_and_without_context_share_text_hash_and_compare_cleanly` | Đạt. Chọn tiêu đề/mô tả hoặc `[]` vào `not_requested`. Đảo sang ứng viên chỉ chọn câu cha cho kết quả `sent` và đảo Fixed/Harmed. |
| ID 104 thiếu dấu vết. Phân biệt snapshot rỗng, snapshot thiếu và bản chụp nhánh API của pair. | `experiment_reports.py` · `context_config`, `saved_context_snapshot`, `candidate_parent_comment_group` | `test_report_parent_104_legacy_missing_metadata_and_empty_snapshot`, `test_report_does_not_use_rebuilt_resume_context_for_copied_prediction` | Đạt. Thiếu dấu vết vào `unknown`, `{}` hợp lệ vào `requested_missing`. Bản chụp dựng khi tiếp tục lượt không thay thế bằng chứng của dự đoán đã có. |
| ID 105 có câu cha và chưa có `ReferenceLabel`. Đối chiếu tổng nhóm với tổng cặp. | `experiment_reports.py` · `api_outcome`, `summarize_outcomes`, `pairwise_api_comparison` | `test_report_parent_105_without_reference_has_null_scores`. Helper `pairwise_report` xác minh các tổng và bốn nhóm trong mỗi ca. | Đạt. Nhóm `sent` có `common_valid_n=1` và `scored_n=0`. Các trường `fixed`, `harmed`, `net_gain` đều `null`. |
| Cùng chữ nhưng khác ID, text hash lệch, API lỗi. | `experiment_reports.py` · `pairwise_api_comparison` | `test_report_parent_groups_exclude_api_errors_different_hashes_and_identical_text_other_ids` | Đạt. Chỉ ID 101 vào giao thành công và được tính token. Hai ID 106/107 cùng hash vẫn là hai mẫu riêng. |
| Quyền theo dự án, quyền quản lý, chấm mù HITL và dữ liệu trong JSON. | `experiment_reports.py` · `context_config`, `pairwise_api_comparison`. Endpoint dùng các kiểm tra quyền sẵn có. | `test_report_keeps_project_manager_and_blind_access_rules`, `test_report_parent_101_and_102_uses_frozen_prediction_after_metadata_changes` | Đạt. Trả 404 khi ngoài dự án, 400 khi truyền ID lượt thuộc dự án khác, 403 khi thiếu quyền quản lý hoặc đang chấm mù. JSON chỉ thêm cấu hình cần đọc và số đếm nhóm. |

## Các lệnh mục 4 và kết quả thực chạy

Dùng Python trong `.venv`, `config.settings_test` và cơ sở dữ liệu SQLite dành cho kiểm thử. `ANNOTAFLOW_ENV_FILE` trỏ tới một đường dẫn tệp thử chưa tồn tại để tiến trình không nạp `.env` làm việc. Các ca mới dùng LLM giả lập. Lượt chạy toàn bộ đặt `ANNOTAFLOW_PLAYWRIGHT_MODULE` tới gói Playwright đã cài, `ANNOTAFLOW_BROWSER_EXECUTABLE` tới Chrome cục bộ và `ANNOTAFLOW_NATIVE_LIFECYCLE_TESTS=1`.

| Lệnh từ gốc repo | Kết quả |
|---|---|
| `python backend/manage.py test tests.test_youtube_context --settings=config.settings_test --noinput` | Đạt 20 test trong 3,037 giây, gồm 7 ca mới. |
| `python backend/manage.py test tests --settings=config.settings_test --noinput` | Đạt 181 test trong 68,972 giây, gồm Playwright và kiểm thử vòng đời Chrome, không skip. |
| `python backend/manage.py makemigrations --check --dry-run --settings=config.settings_test` | `No changes detected`. |
| `python backend/manage.py check --settings=config.settings_test` | `System check identified no issues`. |
| `python scripts/build_frontend.py` | Build `frontend/` sang `dist/` thành công. |
| `npm run check` | Xác minh cú pháp và đường dẫn import cho 70 module source/build. |
| `npm run test:exports` | Đạt 16 bộ chuyển đổi, có kiểm tra Unicode và BIO theo phần token. |

Sandbox ban đầu từ chối ghi thư mục tạm của fixture Python (`PermissionError`) và tạo tiến trình con Node (`spawnSync ... EPERM`). Chạy lại lệnh Django và `npm run check` với quyền chạy tiến trình kiểm thử phù hợp. Kiểm tra bổ sung xác nhận JSON minh họa khớp kết quả endpoint, và các trường cũ khớp `ed1bd0a` trên cùng fixture. `sha256` được tính theo toàn bộ báo cáo nên phản ánh cả các trường mới.

## JSON minh họa — dữ liệu giả lập

Trích một cặp C1/C2 theo fixture ID 101 và 102. Các ID lượt và số liệu dưới đây dùng để đọc cấu trúc JSON.

```json
{
  "pairwise_api_comparison": [
    {
      "run_id_a": 1,
      "run_id_b": 2,
      "condition_a": "api-label-descriptions",
      "condition_b": "api-context",
      "context_config_a": {
        "use_context": false,
        "context_fields": [],
        "few_shot": false,
        "prompt_version": "project-sentence-fewshot-v1"
      },
      "context_config_b": {
        "use_context": true,
        "context_fields": ["video_title", "video_description", "parent_comment"],
        "few_shot": false,
        "prompt_version": "project-sentence-context-v2"
      },
      "common_valid_n": 2,
      "scored_n": 2,
      "fixed": 1,
      "harmed": 1,
      "net_gain": 0,
      "changed_count": 2,
      "input_tokens_a": 20,
      "input_tokens_b": 40,
      "input_token_delta_pct": 100.0,
      "sample_changes": [
        {"comment_id": 101, "text": "Bình luận 101", "baseline_label": "TOXIC", "candidate_label": "NON_TOXIC", "reference_label": "NON_TOXIC", "outcome": "fixed"},
        {"comment_id": 102, "text": "Bình luận 102", "baseline_label": "NON_TOXIC", "candidate_label": "TOXIC", "reference_label": "NON_TOXIC", "outcome": "harmed"}
      ],
      "candidate_parent_comment": {
        "sent": {"common_valid_n": 1, "scored_n": 1, "fixed": 1, "harmed": 0, "net_gain": 1},
        "requested_missing": {"common_valid_n": 1, "scored_n": 1, "fixed": 0, "harmed": 1, "net_gain": -1},
        "not_requested": {"common_valid_n": 0, "scored_n": 0, "fixed": null, "harmed": null, "net_gain": null},
        "unknown": {"common_valid_n": 0, "scored_n": 0, "fixed": null, "harmed": null, "net_gain": null}
      }
    }
  ]
}
```

| Nhóm | Cách đọc ở phía candidate B |
|---|---|
| `sent` | Đã chọn câu cha và bản chụp có nội dung câu cha. |
| `requested_missing` | Đã chọn câu cha và có bản chụp hợp lệ thiếu nội dung câu cha, kể cả `{}`. |
| `not_requested` | Cờ ngữ cảnh đã tắt hoặc danh sách trường đã lưu loại câu cha, kể cả `[]`. |
| `unknown` | Thiếu cấu hình hoặc bản chụp cần thiết để xác định. |

`common_valid_n` đếm mẫu cả hai nhánh API đã dự đoán thành công trên cùng ID và hash. `scored_n` đếm phần có nhãn tham chiếu thuộc schema. `fixed` đếm sai → đúng, `harmed` đếm đúng → sai và `net_gain = fixed - harmed`. Khi `scored_n = 0`, ba chỉ số này là `null`. `changed_count` vẫn tính cả ca đổi nhãn chưa có tham chiếu.

## Xuất C1/C2 từ màn hình HITL

1. Dùng cùng dự án, nguồn hoặc tập ID, schema, kết nối/model và cấu hình sinh. Hai người gán tham chiếu độc lập trước AI, người thứ ba phân xử. Nhập CSV `id,label` qua `POST /api/references` trước khi tạo lượt chứa các ID đó.
2. Mở **Người duyệt nhãn (HITL)**, chọn phạm vi dữ liệu, mở **Lượt hỗ trợ** rồi chọn **Tạo lượt hỗ trợ gán nhãn**. Để so riêng C1/C2 của LLM, chọn **Human/API-only** ở trường **Local** và cùng một **LLM API** cho cả hai lượt. Bỏ chọn **Truy xuất ví dụ đã duyệt** ở cả hai. Với C1, bỏ chọn **Bổ sung ngữ cảnh YouTube cho LLM**. Với C2, giữ dấu chọn. Giao diện bật đủ ba trường cho C2. Có thể truyền `context_fields` khi tạo biến thể qua `POST /api/studio/collaboration/start`.
3. Ghi hai ID thật hiển thị sau dấu `#` trong **Lượt hỗ trợ** và kiểm tra tiến độ. Sau khi chạy xong, dùng tài khoản quản lý dự án đã hoàn tất lượt chấm mù, mở **Cấu hình, phản hồi và báo cáo → Xuất so sánh theo ID**. Nhập ID số theo thứ tự `C1,C2`, bấm **Tải JSON** để lấy `paired-experiment.json`.
4. Mở `pairwise_api_comparison` và kiểm tra `run_id_a` là C1, `run_id_b` là C2. Đọc `context_config_a/b` để xác nhận cấu hình, rồi đọc `candidate_parent_comment` và `sample_changes`. Dùng `outcome=fixed` hoặc `outcome=harmed` để tìm ID ca giúp hoặc gây nhiễu đã có tham chiếu.

## Tuấn bổ sung cho slide 9–10 và 14

| Nội dung cần điền | Nơi lấy khi có lượt thật | Kết quả nghiên cứu hiện tại |
|---|---|---|
| ID lượt chạy C1/C2 | **Lượt hỗ trợ #ID** trên HITL. Đối chiếu `pairwise_api_comparison[].run_id_a` và `run_id_b`. | chưa đo |
| Tập dữ liệu, schema, prompt, model | Nhật ký nguồn/ID của nhóm, `schema_sha256`, `context_config_a/b.prompt_version`, và model/version trong chi tiết dự đoán được phép xem ở HITL. | chưa đo |
| Coverage và số mẫu có tham chiếu | `conditions[]` lọc `branch="api"` và đúng `run_id` để lấy `population`, `valid`, `coverage`. Cặp C1/C2 có `common_valid_n`, `scored_n`. Dùng `strict_paired_n` để ghi số mẫu ứng với bảng Macro-F1. | chưa đo |
| Macro-F1 nhãn câu | `conditions[].strict_paired_metrics.macro_f1` theo ID lượt và `branch="api"`, đối chiếu `strict_paired_ids`. | chưa đo |
| Fixed, Harmed, Net Gain và ID minh họa | `pairwise_api_comparison[].fixed`, `harmed`, `net_gain` và các trường cùng tên trong `candidate_parent_comment`. Lấy ID từ `sample_changes[].comment_id` theo `outcome`. | chưa đo |
| Token | `input_tokens_a/b` và `input_token_delta_pct` trên cùng giao API hợp lệ. `conditions[].input_tokens` và `output_tokens` là tổng trên dự đoán hợp lệ của từng lượt. | chưa đo |
| Độ trễ | `conditions[].avg_latency_ms` theo hai hàng `branch="api"`. Số trung bình tính trên các dự đoán thành công của từng lượt. | chưa đo |

Nhóm điền ID lượt và số liệu vận hành sau lượt thật. Các chỉ số dựa trên đúng/sai ghi **chưa đo** khi chưa có mẫu ghép cặp nào có tham chiếu hợp lệ. Nếu chỉ một phần giao có tham chiếu, ghi `scored_n` cạnh Fixed/Harmed và `strict_paired_n` cạnh Macro-F1.
