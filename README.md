# AnnotaFlow Studio 3

## Cập nhật M1–M3: phối hợp hai mô hình

**Human-in-the-loop** nằm ở menu **Người duyệt nhãn (HITL)** (`#human-review`), cùng
**Gán nhãn thủ công** (`#manual-annotation`). Bước chạy tự động mặc định chuyển sang hàng đợi
người duyệt; nhãn người được xuất riêng và quản lý có thể duyệt phản hồi của thành viên khác.
Xem [hướng dẫn HITL](docs/HUMAN_IN_THE_LOOP_VI.md).

**Quản lý nhãn** có trang riêng `#label-management`, dùng chung API với workspace,
có phân quyền, revision, giữ lịch sử và giữ bản nháp khi quay lại. Xem
[hướng dẫn quản lý nhãn](docs/LABEL_MANAGEMENT_VI.md); chạy migration mới trước khi dùng bản cập nhật.

Nhánh phát triển `feat/code-update-20261114` bổ sung luồng **Phối hợp hai mô hình** và
**Kiểm tra theo ngân sách**: cặp Prediction có phiên bản, quyết định người dùng có audit,
schema bất biến, retrieval phản hồi đã duyệt, train theo đợt và kích hoạt/rollback bằng validation.
P0–P3 có grouping local–API mới; lịch sử A/B/C/D vẫn giữ nghĩa AI so với người lượt đầu.

Sau cập nhật chạy migration và build frontend, rồi chạy native như cũ.
Hướng dẫn lệnh và demo không cần API key: [docs/DEMO_SCRIPT_VI.md](docs/DEMO_SCRIPT_VI.md).
Đối chiếu phần kế thừa/đóng góp: [docs/CONTRIBUTION_MATRIX.md](docs/CONTRIBUTION_MATRIX.md).
Protocol và giới hạn: [docs/EXPERIMENT_PROTOCOL.md](docs/EXPERIMENT_PROTOCOL.md),
[docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md).
Kịch bản demo dùng để kiểm tra luồng thao tác. Khi đánh giá mô hình, cần tách kết quả gọi API thật và nhãn tham chiếu do người đọc độc lập xác nhận.

Dataset ViHOS, mã train gốc và hồ sơ đối chiếu được bổ sung trong `datasets/`,
`training/`. Xem [hướng dẫn tích hợp và minh chứng train](docs/HUONG_DAN_TICH_HOP_DATASET_VA_MINH_CHUNG_TRAIN.md).

Nhánh **huong-moi**: ML Local tự gán nhãn; khi có API key, LLM chạy song song
trên cùng dữ liệu và bộ nhãn. Trang kết quả có biểu đồ tỷ lệ nhãn, thời gian từng
luồng, lọc bất đồng và xuất CSV. Xem [hướng dẫn tự gán nhãn](docs/AUTO_LABEL_VI.md).

Website đồ án chuyên ngành cho nhóm 3 người, viết mới bằng **Django 5.2 + PostgreSQL**, tham khảo [AnnotaHub](https://github.com/vdhong/AnnotaHub). Mục Tài khoản hiển thị phiên bản PostgreSQL đang kết nối. Giao diện navy, tiếng Việt/Anh, responsive. Không dùng máy chủ, tài khoản hay thương hiệu của AnnotaHub.

## Chạy trên Windows — không cần Docker

1. Cài **Python 3.12 64-bit** và **PostgreSQL 18 (hoặc 15–17)**. Ghi nhớ mật khẩu tài khoản PostgreSQL `postgres` khi cài.
2. Giải nén source vào đường dẫn ngắn, ví dụ `C:\AnnotaFlow`.
3. Nhấp đúp `RUN_NATIVE_WINDOWS.bat`. Lần đầu script hỏi kết nối PostgreSQL, tạo role ứng dụng riêng, database, migrations và dữ liệu demo.
4. Cửa sổ web AnnotaFlow tự mở khi backend sẵn sàng. Dùng `tv1`, `tv2`, `tv3` với mật khẩu demo script in trên máy bạn. Lần sau xem `DEMO_PASSWORD` trong `.env.local` nếu cần.

Web native dùng duy nhất cổng 8000 cho cả giao diện và API, ưu tiên mở bằng **Google Chrome** trong cửa sổ app riêng; dùng Edge khi máy chưa cài Chrome.
**Đóng cửa sổ web AnnotaFlow sẽ tự dừng backend và các tiến trình con, giải phóng cổng 8000.**
Reload/chuyển trang vẫn giữ app chạy. Ctrl+C hoặc đóng terminal BAT cũng dừng app.
Phiên đăng nhập của cửa sổ này được giữ trong `backend/private_data/native-browser/`; các cửa sổ trình duyệt thông thường không bị đóng. PostgreSQL chạy riêng để lưu dữ liệu.

Xem [QUICKSTART_VI.md](QUICKSTART_VI.md). Cách này không cần Docker, WSL, Redis hoặc GPU. Tác vụ dùng 2 luồng trong tiến trình web, phù hợp local/nhóm nhỏ; không phải hàng đợi production bền vững. Có recovery sau khi tiến trình dừng.

## Khi LLM giới hạn yêu cầu (HTTP 429)

Mỗi kết nối LLM từ xa mặc định gửi cách nhau ít nhất 1 giây. Có thể tăng
`LLM_REQUEST_INTERVAL` trong `.env.local` (Windows) hoặc `.env` (Docker) rồi khởi động lại.
Windows lưu thời gian chờ trong tiến trình web. Docker Compose dùng chung Redis
cho web và worker qua `LLM_RATE_CACHE_URL`.

Khi nhận lỗi 429 trong lượt hỗ trợ, AnnotaFlow tạm dừng gửi qua kết nối đó
theo `Retry-After` của nhà cung cấp, mặc định 60 giây nếu thiếu thông tin.
Bạn vẫn có thể dùng kết quả Local hoặc gán nhãn thủ công. Khi hết đếm ngược,
chọn **Thử lại LLM API** để chạy những câu còn thiếu. Ứng dụng không tự gửi lại
yêu cầu có thể tính phí.

## Các chức năng đã triển khai

- Tài khoản: đăng ký/đăng nhập/đăng xuất, nhớ phiên, đổi mật khẩu, xác minh email, reset mật khẩu. Mặc định email local ghi vào file; SMTP cần cấu hình để gửi thật.
- Dự án: tạo/chuyển dự án; bộ nhãn tùy chỉnh; hướng dẫn; khóa/mở lại; lưu trữ; redundancy; chế độ độc lập; quyền manager/annotator; mời theo email bằng liên kết có hạn.
- Dữ liệu: văn bản, CSV UTF-8 có mapping, YouTube bình luận gốc + replies phân trang, ngữ cảnh cha, lọc/tìm/phân trang, quản lý nguồn, tiến độ, dừng/tiếp tục tác vụ.
- Gán nhãn: nhãn câu và spans riêng, Unicode offsets, chọn từ/Shift dải, phím tắt, skip, sửa nhãn có revision, undo, ghi chú, lịch sử, theo dõi tiếp xúc AI.
- Chất lượng: Krippendorff alpha nominal, Cohen kappa theo cặp, đóng góp, bất đồng câu hoặc spans, phân xử gold. Đồng thuận không tự chứng minh độ đúng.
- Phiên bản dữ liệu: snapshot/checksum, tải JSON, khôi phục lớp nhãn trên cùng ID/văn bản với backup tự động, giữ dữ liệu khác và lớp lượt đầu nghiên cứu.
- **16 định dạng xuất**: CoNLL/BIO, full CoNLL, HF JSONL, spaCy JSON, Doccano, Label Studio, sentence/token JSON, JSONL, XML, sentence/token/span/annotation CSV, XLSX, chat JSONL. Phạm vi all/labelled/human/gold.
- **Model tự train**: chọn Logistic Regression, Linear SVM hoặc Complement Naive Bayes, upload train/validation/test, loại giao nhau, chọn siêu tham số trên validation, đăng ký artifact và báo cáo.
- **API thay được trên UI**: Gemini, Ollama, OpenAI-compatible; model ID, endpoint, khóa mã hóa, giá token và kiểm tra kết nối. Chọn model/API theo dự án.
- Đánh giá: accuracy, precision/recall/macro-F1, từng lớp, confusion matrix, baseline đa số, API ghép cặp cùng mẫu test, token/latency/chi phí ước tính và lịch sử từng lượt.
- Thực nghiệm nhị phân: lượt đầu có AI được đóng băng, nhóm A/B/C/D, random/fixed/fixed+exploration/adaptive, lượt hai mù, người thứ ba phân xử, ngân sách và tham chiếu độc lập.

## Bộ model hiện tại

Ba model từ `vihos-models-full.zip`: **PhoBERT-base, XLM-R base, XLM-R large**.
Trọng số đặt tại `backend/artifacts/transformers/vihos-full/` và chạy offline trên backend.
Xem [MODELS_VI.md](MODELS_VI.md) để tải, cài đặt và kiểm tra model.

| Model | Span F1 partial | Span F1 strict | Char F1 |
|---|---:|---:|---:|
| PhoBERT-base | 0,7419 | 0,5006 | 0,6559 |
| XLM-R base | 0,7786 | 0,5400 | 0,6848 |
| XLM-R large | 0,7825 | 0,5505 | 0,7023 |

Đây là số liệu test từ `metrics.json` được cung cấp, chưa được đo lại trong ứng dụng.
Không diễn giải F1 span thành accuracy hoặc Macro-F1 phân loại câu. Nhãn câu được suy ra
từ span độc hại. Chưa có điểm API hoặc kết quả thí nghiệm người dùng cho bộ model này.

Các trọng số TF-IDF cũ đã được bỏ. Demo tĩnh hiển thị báo cáo; suy luận Transformer cần
chạy source Django. Lịch sử model cũ trong database được giữ ở trạng thái `retired`.

## Sửa API, chọn model và chỉnh giao diện

- Thay nhà cung cấp/model API: trang **Model & API → Thêm kết nối**, nhập protocol, endpoint, model ID, API key. Chọn kết nối rồi bấm kiểm tra khi muốn gửi request thật.
- Host mới cần thêm vào `AI_ALLOWED_HOSTS` trong `.env.local`/`.env` rồi khởi động lại. Không mở allowlist tùy tiện.
- Chọn model đã train bằng nút **Chọn model**; train phiên mới bằng **Huấn luyện mới**. Không cần sửa source để đổi trong 3 thuật toán đã có.
- Giao diện nguồn ở `frontend/src/features/<tính-năng>/`, shared ở `frontend/src/core/`. Chạy `python scripts/build_frontend.py` sau khi sửa. `dist/` là output, không chỉnh trực tiếp.
- Thêm adapter mới: [docs/EXTENDING.md](docs/EXTENDING.md). Cấu trúc: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Docker tùy chọn

```bash
python scripts/setup_env.py
docker compose up --build
```

Windows có `START_WINDOWS.bat`. Docker dùng PostgreSQL 15 + Redis + Celery, cổng web chỉ localhost. Không chạy cả native và Docker cùng cổng 8000.

Compose gắn `backend/artifacts/transformers/` ở chế độ chỉ đọc cho cả web và worker để tránh sao chép trọng số vào image. Nếu dùng ViHOS, hãy xác minh mô hình trên máy chủ theo [MODELS_VI.md](MODELS_VI.md) trước khi chạy. Image mặc định chỉ cài `requirements.txt`. Để suy luận bằng Transformers trong Docker, cần cài thêm `requirements/transformers.txt` trong image.

## Kiểm thử và giới hạn bàn giao

Xem [docs/VERIFICATION.md](docs/VERIFICATION.md) và [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md). Backend local cần PostgreSQL thật; bản online tĩnh chỉ là demo trình duyệt, không có backend PostgreSQL được host kèm.

Môi trường bàn giao chưa chạy PostgreSQL 15/Windows thật hoặc thử tải production; không mô tả bản này là production đã kiểm chứng. Các luồng API/YouTube/email được kiểm tra bằng mocks/local mail, cần khóa/cấu hình của nhóm để chạy thật.

Dữ liệu minh họa 36 câu là văn bản tự tạo. Mã nguồn tham khảo và dataset được ghi tại [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
