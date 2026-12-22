# Dữ liệu ViHOS và kết quả huấn luyện

## Nguồn dữ liệu

Năm tệp CSV trong [datasets/ViHOS](../datasets/ViHOS/README.md) được nhập từ `datasets.zip`. Theo hồ sơ nhập dữ liệu, cả năm tệp trùng từng byte với các tệp tương ứng trong gói trước huấn luyện. Nguồn được ghi trong hồ sơ là [ViHOS](https://github.com/phusroyal/ViHOS). Xem [bảng kê tệp và mã băm](../training/provenance/import_manifest.json) và [thông tin sử dụng tài nguyên](../THIRD_PARTY_NOTICES.md) trước khi chia sẻ lại.

| Tập | Số câu | Cách đọc |
|---|---:|---|
| Train | 8.844 | Có hai cách tách văn bản theo âm tiết (Syllable) hoặc từ (Word). |
| Dev | 1.106 | Dùng để chọn phiên bản mô hình. Cũng có hai cách tách. |
| Test | 1.106 | Dùng chung một tệp. `content` chứa câu, `index_spans` chứa các vị trí ký tự được đánh dấu. |

Hai cách tách biểu diễn cùng tập câu nên chỉ tính mỗi câu một lần. Mã đọc dữ liệu ghép các vị trí ký tự thành đoạn. Hàm `load_all` đọc cả năm tệp, kể cả khi chỉ chạy một cấu hình. Mở tệp ở chế độ chỉ đọc để tránh phần mềm bảng tính đổi mã hóa hoặc dấu xuống dòng.

## Kiểm tra trên Windows

Sau khi [cài môi trường](../QUICKSTART_VI.md), mở PowerShell ở thư mục gốc. Ba lệnh sau kiểm tra tệp, đọc dữ liệu và in lệnh dự kiến cho XLM-R base.

```powershell
.\.venv\Scripts\python.exe -X utf8 scripts/verify_training_bundle.py
.\.venv\Scripts\python.exe -X utf8 training/vihos/train_vihos.py --check-data --data-root datasets/ViHOS
.\.venv\Scripts\python.exe -X utf8 training/run_experiment.py --model xlmr-base --dry-run
```

Nếu đã [cài trọng số](../MODELS_VI.md), chạy thêm lệnh dưới đây. Chương trình đọc khoảng 3,9 GB khi có đủ ba mô hình.

```powershell
.\.venv\Scripts\python.exe -X utf8 scripts/verify_training_bundle.py --weights
```

Kiểm tra từng dòng kết quả. `SKIP` nghĩa là hạng mục đó chưa được xác minh. Với trọng số chỉ có phần đầu SHA-256 trong bảng kê, chương trình chỉ đối chiếu phần đầu tương ứng. Có thể tra thêm [thông tin gói mô hình](model-bundle.json).

## Kết quả có sẵn trong dự án

Các điểm dưới đây lấy từ mục `test` trong từng tệp kết quả nhập kèm. Bấm tên mô hình để xem số liệu gốc.

| Mô hình | Span F1 khớp một phần | Span F1 khớp hoàn toàn | F1 theo ký tự |
|---|---:|---:|---:|
| [PhoBERT-base](../training/evidence/imported/after/metrics/phobert-base.json) | 0,7419 | 0,5006 | 0,6559 |
| [XLM-R base](../training/evidence/imported/after/metrics/xlmr-base.json) | 0,7786 | 0,5400 | 0,6848 |
| [XLM-R large](../training/evidence/imported/after/metrics/xlmr-large.json) | 0,7825 | 0,5505 | 0,7023 |

Các chỉ số này đo khả năng tìm đoạn hoặc ký tự độc hại. Muốn đánh giá nhãn của cả câu trên bình luận YouTube, cần dùng [quy trình đối chiếu với nhãn tham chiếu](EXPERIMENT_PROTOCOL.md). Kiểm tra tệp chỉ xác nhận mức độ khớp với hồ sơ lưu trữ. Muốn xác định người thực hiện, thời điểm và môi trường huấn luyện cần có nhật ký của lần chạy đó.

## Ghi nhận một lần chạy mới

Ba tệp trong [training/vihos](../training/vihos/) phụ trách đọc dữ liệu, huấn luyện và đánh giá. Chương trình [run_experiment.py](../training/run_experiment.py) gọi các tệp này và lưu kết quả riêng cho từng lần chạy. [Cấu hình hiện tại](../training/configs/three_models.json) dùng bản âm tiết, seed 42 và độ dài tối đa 128 khi huấn luyện.

| Mô hình | Epoch | Batch | Tốc độ học | Số bước tích lũy gradient |
|---|---:|---:|---:|---:|
| `phobert-base` | 5 | 32 | 2e-5 | 1 |
| `xlmr-base` | 5 | 16 | 3e-5 | 1 |
| `xlmr-large` | 4 | 8 | 1e-5 | 2 |

Ghi nhận mã huấn luyện, cấu hình và dữ liệu trong Git trước khi chạy. Thay `--dry-run` ở lệnh thứ ba bằng một trong các lựa chọn sau. Các chế độ huấn luyện có thể phải tải mô hình và cần đủ bộ nhớ.

- `--mode smoke` chạy thử một epoch với tối đa 300 câu train và 200 câu dev để phát hiện lỗi môi trường.
- `--mode evaluate` đọc trọng số đã có và ghi `evaluation.json`. Có thể chọn thư mục bằng `--weights`. Mã đánh giá riêng mặc định dùng độ dài 160 nên cần ghi rõ cấu hình khi so điểm.
- `--mode train` huấn luyện trên toàn bộ tập train. Đây cũng là chế độ mặc định nếu bỏ cả `--mode` và `--dry-run`.

Đối chiếu `manifest.json` và `process.log` trong `training/evidence/runs/<run-id>/`. Kiểm tra commit, dữ liệu, thời gian, lệnh, trạng thái kết thúc và cờ `full_data_training_complete` trước khi ghi kết quả vào báo cáo. Trọng số mới nằm ở `training/runs/<run-id>/model/`. Xem thêm [hướng dẫn huấn luyện](../training/README.md).

## Đưa mô hình vào ứng dụng

Dừng máy chủ, sao lưu phiên bản đang dùng và kiểm tra cấu trúc thư mục theo [hướng dẫn cài mô hình](../MODELS_VI.md). Khi thay trọng số, giữ `verified.json` cũ cùng bản sao lưu. Chỉ chạy lệnh sau khi đã chọn đúng cơ sở dữ liệu vì lệnh sẽ đăng ký mô hình trong ứng dụng.

```powershell
$env:ANNOTAFLOW_ENV_FILE = Join-Path (Get-Location) '.env.local'
.\.venv\Scripts\python.exe -X utf8 backend/manage.py import_transformers --verify
```

Khởi động lại ứng dụng, kiểm tra tên phiên bản trong **Mô hình & API** và thử trên một nhóm câu đã biết nhãn trước khi dùng cho cả dự án.
