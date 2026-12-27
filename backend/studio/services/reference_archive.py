"""Read only the archived A/B responses, never extract or execute archive contents."""
import hashlib
import io
import json
from zipfile import BadZipFile, ZipFile

from .adaptation import checksum

# Fingerprints of the original offline study and the ID/text/parent triples
# verified against both independent, blank worksheets. No comments or keys in Git.
STUDY = '5cde0fa9d342c23e02c6684d31798320e361c51eaa5030c0b99c7edea5985e20'
SAMPLES = '31c933b56ec813759af7ed17c63c86d6c07a706b2bf46d5f72bcbc4a6b7bec19'


def archived_pairs(upload, run):
    if not upload or upload.size > 10 * 1024 * 1024:
        raise ValueError('Chọn Minh_chung_AnnotaFlow.zip hoặc doi_chieu_ab.jsonl, tối đa 10 MB.')
    raw = upload.read()
    if upload.name.lower().endswith('.zip'):
        try:
            with ZipFile(io.BytesIO(raw)) as archive:
                files = [f for f in archive.infolist() if f.filename == 'Ngu_canh_LLM/doi_chieu_ab.jsonl']
                if len(files) != 1:
                    raise ValueError('Cần đúng một tệp Ngu_canh_LLM/doi_chieu_ab.jsonl.')
                with archive.open(files[0]) as stream:
                    raw = stream.read(100_001)
        except (BadZipFile, RuntimeError, OSError, EOFError) as exc:
            raise ValueError('Không đọc được tệp minh chứng.') from exc
    if hashlib.sha256(raw).hexdigest() != STUDY:
        raise ValueError('Tệp không khớp bản minh chứng 22 cặp đã kiểm tra.')
    results = {}
    for line in raw.decode('utf-8-sig').splitlines():
        row = json.loads(line)
        entry = results.setdefault(row['id'], {})
        if row['arm'] in entry or row['arm'] not in ('A', 'B'):
            raise ValueError('Điều kiện A/B bị trùng hoặc không hợp lệ.')
        entry[row['arm']] = {k: row[k] for k in ('label', 'model', 'input_tokens', 'output_tokens', 'prompt_sha256')}
    triples = sorted([i['id'], i['text'], i['context']] for i in run.items if i.get('id') in results)
    if (len(results) != 22 or any(len(pair) != 2 for pair in results.values())
            or checksum(triples) != SAMPLES):
        raise ValueError('Mã câu, lời đáp hoặc bình luận cha không khớp lượt gốc. Kiểm tra dự án và mã lượt.')
    return [(cid, text, parent, results[cid]) for cid, text, parent in triples]
