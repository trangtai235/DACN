"""Compare saved predictions on identical snapshots. No inference or label writes."""
from collections import Counter
from io import BytesIO

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from experiments.training import metrics
from studio.models import AutoLabelRun
from .adaptation import schema_labels, text_hash
from .experiment_reports import saved_context_snapshot
from .exports import protect
from .ground_truth import agreement


def available_runs(dataset):
    return AutoLabelRun.objects.filter(
        project=dataset.project, schema__sha256=dataset.schema.sha256,
        pairs__comment_id__in=dataset.items.values('original_id')).distinct().order_by('-id')


def predictions(dataset, rows, run_ids):
    if dataset.origin['kind'] == 'archive':
        return {arm: {i.original_id: i.archived[arm] for i in rows} for arm in ('A', 'B')}, True
    if not 1 <= len(run_ids) <= 2 or len(set(run_ids)) != len(run_ids):
        raise ValueError('Chọn một hoặc hai lượt khác nhau.')
    lookup = {r.original_id: r.text_hash for r in rows}
    labels = {r['key'] for r in schema_labels(dataset.schema)}
    runs = {r.pk: r for r in available_runs(dataset).filter(pk__in=run_ids)}
    if len(runs) != len(run_ids):
        raise ValueError('Cần cùng dự án, bộ nhãn và ít nhất một mã bình luận chung.')
    columns = {}
    for arm, run_id in zip(('A','B'), run_ids):
        run = runs[run_id]
        branches = {}
        if run.local_job_id and 'Local' not in columns:
            branches['local'] = 'Local'
        if run.llm_job_id:
            branches['api'] = arm
        for key in branches.values():
            columns[key] = {}
        pairs = run.pairs.filter(comment_id__in=lookup).select_related('local_prediction','api_prediction')
        for pair in pairs:
            if not (lookup[pair.comment_id] == pair.text_hash == text_hash(pair.text, pair.context)):
                continue
            for branch, key in branches.items():
                pred = getattr(pair, branch + '_prediction')
                if (not pred or pred.comment_id != pair.comment_id or pred.label not in labels
                        or pair.branches.get(branch, {}).get('state') != 'complete'):
                    continue
                columns[key][pair.comment_id] = {
                    'label': pred.label, 'model': pred.model_version, 'run': run_id, 'prediction': pred.pk,
                    'context': saved_context_snapshot(pair, dataset.project_id) if branch == 'api' else {},
                    'input_tokens': pred.input_tokens, 'output_tokens': pred.output_tokens,
                    'cost': pred.estimated_cost_usd if run.connection_config.get('input_price')
                            or run.connection_config.get('output_price') else None}
    if not columns:
        raise ValueError('Lượt chưa có mô hình để so sánh.')
    controlled = False
    if 'A' in columns and 'B' in columns:
        a, b = [runs[i] for i in run_ids]
        common = columns['A'].keys() & columns['B'].keys()
        def only_parent(cid):
            left, right = columns['A'][cid], columns['B'][cid]
            ctx = dict(right['context'] or {})
            return (bool(ctx.pop('parent_comment', None)) and left['context'] == ctx
                    and left['model'] == right['model'])
        controlled = bool(common and a.connection_config == b.connection_config
                          and not a.options.get('few_shot') and not b.options.get('few_shot')
                          and a.options.get('prompt_version') == b.options.get('prompt_version')
                          and all(only_parent(i) for i in common))
    return columns, controlled


def score(keys, truth, column, ids):
    if not ids:
        return None
    y = [keys.index(truth[i]) for i in ids]
    predicted = [keys.index(column[i]['label']) for i in ids]
    result = metrics(y, predicted, keys)
    correct = sum(a == b for a, b in zip(y, predicted))
    return {'correct': correct, 'wrong': len(ids)-correct, **result}


def usage(column, ids):
    costs = [column[i].get('cost') for i in ids]
    return {'input': sum(column[i]['input_tokens'] for i in ids),
            'output': sum(column[i]['output_tokens'] for i in ids),
            'usd': sum(costs) if costs and None not in costs else None}


def report(dataset, run_ids):
    if dataset.status != 'locked':
        raise PermissionError('Khóa bộ nhãn trước khi xem kết quả.')
    rows = list(dataset.items.order_by('original_id'))
    keys = [r['key'] for r in schema_labels(dataset.schema)]
    truth = {r.original_id: r.final_label for r in rows}
    columns, controlled = predictions(dataset, rows, run_ids)
    common = set(truth).intersection(*columns.values())
    scores = {key: {'valid': len(col), 'missing': len(rows)-len(col),
                    'models': sorted({v['model'] for v in col.values()}),
                    'runs': sorted({v['run'] for v in col.values() if 'run' in v}),
                    'metrics': score(keys, truth, col, common)} for key, col in columns.items()}
    outcomes = {}
    ab = None
    if 'A' in columns and 'B' in columns:
        ids = sorted(columns['A'].keys() & columns['B'].keys())
        for i in ids:
            a, b = (columns[key][i]['label'] == truth[i] for key in ('A', 'B'))
            outcomes[i] = ('both_right' if b else 'harmed') if a else ('fixed' if b else 'both_wrong')
        counts = Counter(outcomes.values())
        ab = {'n': len(ids), 'parent_only': controlled,
              **{k: counts[k] for k in ('fixed','harmed','both_right','both_wrong')}}
        for arm in ('A', 'B'):
            ab[arm] = {'metrics': score(keys, truth, columns[arm], ids), **usage(columns[arm], ids)}
        if ids:
            for name in ('accuracy','macro_f1'):
                ab['delta_' + name] = ab['B']['metrics'][name] - ab['A']['metrics'][name]
    details = [{'id': r.original_id, 'text': r.text, 'context': r.context, 'truth': r.final_label,
                'vote_a': r.vote_a, 'vote_b': r.vote_b, 'decision': r.decision, 'check': r.spot_check,
                'outcome': outcomes.get(r.original_id), 'included': r.original_id in common,
                'predictions': {key: col[r.original_id]['label'] if r.original_id in col else None
                                for key, col in columns.items()}} for r in rows]
    return {'name': dataset.name, 'version': dataset.version, 'origin': dataset.origin,
            'judge_prior_exposure': dataset.judge_prior_exposure,
            'keys': keys, 'n': len(rows), 'common': len(common), 'scores': scores,
            'locked_at': dataset.locked_at.isoformat(), 'locked_by': dataset.locked_by_id,
            'schema': dataset.schema.sha256,
            'agreement': agreement(rows), 'ab': ab, 'details': details}


def workbook(result):
    book = Workbook()
    book.remove(book.active)

    def sheet(title, headers, values):
        ws = book.create_sheet(title)
        ws.append(headers)
        for row in values:
            ws.append([protect(ILLEGAL_CHARACTERS_RE.sub('', v)) if isinstance(v, str) else v for v in row])
        ws.freeze_panes = 'B2'
        ws.auto_filter.ref = ws.dimensions
        for cell in ws[1]:
            cell.font = Font(bold=True)
        for i, col in enumerate(ws.columns, 1):
            ws.column_dimensions[get_column_letter(i)].width = min(55, max(13, max(len(str(c.value)) for c in col)+3))

    keys, scores, details = result['keys'], result['scores'], result['details']
    sheet('Tổng quan', ['Nội dung','Giá trị'], [
        ['Bộ nhãn',result['name']], ['Phiên bản',result['version']], ['Nguồn',result['origin']['name']],
        ['Hướng dẫn và nhãn (SHA-256)',result['schema']], ['Khóa lúc',result['locked_at']],
        ['Mã người khóa',result['locked_by']], ['Dự đoán có trước khi chấm',
         bool(result['origin'].get('previous_predictions') or result['origin']['kind']=='archive')],
        ['Loại',result['origin']['kind']], ['Tổng số', result['n']], ['Mẫu chung',result['common']],
        ['Người chấm độc lập', 2],
        ['Người phân xử từng xem gợi ý AI hoặc nhãn cũ', result['judge_prior_exposure']],
        ['Lưu ý khi diễn giải', 'Phân xử có nguy cơ thiên lệch do đã xem kết quả trước.'
         if result['judge_prior_exposure'] else 'Không ghi nhận việc xem trước khi phân công.'],
        ['Quy ước','Tỷ lệ từ 0 đến 1. Ô trống là thiếu kết quả hoặc không xác định.'],
        ['Lưu ý','Chỉ so sánh dự đoán khớp ID, nội dung và nhãn tham chiếu.']])
    sheet('Ground Truth', ['ID','Người 1','Nhãn 1','Ghi chú 1','Người 2','Nhãn 2','Ghi chú 2',
                           'Kiểm tra mẫu','Người xử','Nhãn xử','Lý do','Chốt'],
          ([r['id'],r['vote_a']['user'],r['vote_a']['label'],r['vote_a']['note'],r['vote_b']['user'],
            r['vote_b']['label'],r['vote_b']['note'],r['check'],r['decision'].get('user'),
            r['decision'].get('label'),r['decision'].get('note'),r['truth']] for r in details))
    sheet('Đồng thuận', ['Trước phân xử','Giá trị'], list(result['agreement'].items()))
    table, matrix = [], []
    for name, values in scores.items():
        m = values['metrics'] or {}
        for label in ['macro avg', *keys]:
            by_class = m.get('per_class', {}).get(label, {})
            table.append([name, ', '.join(values['models']), ', '.join(map(str,values['runs'])), values['valid'],
                          values['missing'],result['common'],m.get('correct'),m.get('wrong'),m.get('accuracy'),
                          label,by_class.get('precision'),by_class.get('recall'),by_class.get('f1-score')])
        for label, row in zip(keys, m.get('confusion_matrix', [])):
            matrix.append([name,label,*row])
    sheet('Đánh giá', ['Nhánh','Mô hình','Lượt','Hợp lệ','Thiếu','Mẫu chung','Đúng','Sai','Accuracy',
                       'Lớp','Precision','Recall','F1'],table)
    sheet('Ma trận nhầm lẫn',['Nhánh','Tham chiếu',*keys],matrix)
    ab = result['ab'] or {}
    comparison = [[k,v] for k,v in ab.items() if k not in ('A','B')]
    for arm in ('A','B'):
        if arm in ab:
            values = ab[arm]
            comparison.extend([[arm+' '+k,values.get(k)] for k in ('input','output','usd')])
            comparison.extend([[arm+' '+k,(values['metrics'] or {}).get(k)] for k in ('accuracy','macro_f1')])
    sheet('Ngữ cảnh A B',['Chỉ số','Giá trị'],comparison)
    sheet('Chi tiết',['ID','Bình luận cha','Bình luận','Tham chiếu',*scores,'Mẫu chung','Đối chiếu A/B'],
          ([r['id'],r['context'],r['text'],r['truth'],*r['predictions'].values(),r['included'],r['outcome']] for r in details))
    out = BytesIO()
    book.save(out)
    return out.getvalue()
