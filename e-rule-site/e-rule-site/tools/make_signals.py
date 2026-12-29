"""네 매매법(E규칙·피보나치·삼각수렴 되돌림·로또봉) 오늘의 신호를 data/signals.json으로 만듦.
GitHub Actions에서 update_data.py 다음에 실행. 백테스트 코드(methods_live.py, regime_today.py)를 그대로 씀.
- 장세 기록: data/market_regime_history.csv (latest.csv 날짜를 이어 붙여 저장)
- 외국인·기관 순매수: data/flow/flow.csv (빠진 날을 KRX에서 받아 붙임, 최근 120거래일만 남김)
  KRX에서 못 받으면 그대로 두고 계속 진행(조건 ②④가 '?'로 나옴)
"""
import os, sys, json, shutil, tempfile, time
import pandas as pd, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
SITE = os.path.dirname(HERE); DATA = os.path.join(SITE, 'data')
LATEST = os.path.join(DATA, 'latest.csv'); WEEKLY = os.path.join(DATA, 'weekly.csv')
HIST = os.path.join(DATA, 'market_regime_history.csv'); FLOW = os.path.join(DATA, 'flow', 'flow.csv')
OUT = os.path.join(DATA, 'signals.json')
import methods_live as ml, regime_today as rt
ml.FLOW_DIR = os.path.dirname(FLOW)


def update_flow(dates, krx=None):
    """latest.csv에 있는데 flow.csv에 없는 날의 외국인·기관 순매수(백만원)를 받아 붙임."""
    fl = pd.read_csv(FLOW, dtype={'티커': str}, encoding='utf-8-sig') if os.path.exists(FLOW) else pd.DataFrame(columns=['티커', '날짜', '외국인', '기관'])
    have = set(fl['날짜'].astype(str))
    todo = [d for d in dates if d not in have and d > (max(have) if have else '0000')][-10:]
    if not todo: return fl, 'flow 최신'
    if krx is None:
        try:
            from pykrx import stock as krx
        except Exception as e:
            return fl, f'pykrx 없음: {e}'
    new = []
    for d in todo:
        ymd = d.replace('-', ''); part = {}
        try:
            for inv, col in (('외국인', '외국인'), ('기관합계', '기관')):
                for mkt in ('KOSPI', 'KOSDAQ'):
                    x = None
                    for k in range(3):
                        try:
                            x = krx.get_market_net_purchases_of_equities(ymd, ymd, mkt, inv); break
                        except Exception:
                            time.sleep(2 * (k + 1))
                    if x is None or x.empty or '순매수거래대금' not in x.columns: raise RuntimeError(f'{d} {mkt} {inv} 자료 없음')
                    for tk, v in (x['순매수거래대금'] / 1e6).round().astype('int64').items():
                        part.setdefault(str(tk).zfill(6), {})[col] = int(v)
                    time.sleep(0.5)
        except Exception as e:
            print('순매수 받기 실패:', e); break
        new += [dict(티커=tk, 날짜=d, 외국인=v.get('외국인', 0), 기관=v.get('기관', 0)) for tk, v in part.items()]
        print('순매수', d, len(part), '종목')
    if new:
        fl = pd.concat([fl, pd.DataFrame(new)], ignore_index=True)
        keep = sorted(fl['날짜'].astype(str).unique())[-120:]
        fl = fl[fl['날짜'].astype(str).isin(keep)]
        fl.to_csv(FLOW, index=False, encoding='utf-8-sig')
    return fl, f'flow {len(new)}줄 추가'


def tri_conditions(t, flow_by_tk):
    """삼각수렴 되돌림: ①돌파 주 외국인+기관 순매수 > 0 ②돌파 뒤 외국인·기관 둘 다 순매도."""
    f = flow_by_tk.get(t['종목'])
    if f is None: return [None, None]
    d, fr, ins = f
    ws = t['돌파주']; we = (pd.Timestamp(ws) + pd.Timedelta(days=6)).strftime('%Y-%m-%d')
    inw = [i for i, x in enumerate(d) if ws <= x <= we]; after = [i for i, x in enumerate(d) if x > we]
    c1 = (sum(fr[i] + ins[i] for i in inw) > 0) if inw else None
    c2 = (sum(fr[i] for i in after) < 0 and sum(ins[i] for i in after) < 0) if after else None
    return [c1, c2]


def build(krx=None, save=True):
    df = pd.read_csv(LATEST, dtype={'티커': str}, encoding='utf-8-sig'); df['티커'] = df['티커'].astype(str).str.zfill(6)
    names = dict(zip(df['티커'], df['종목명'])) if '종목명' in df else {}
    last = str(df['날짜'].max()); dates = sorted(df['날짜'].astype(str).unique())
    # 장세
    hist = rt.merge(rt.load_hist(HIST), rt.daily_stats(df))
    if save: hist.to_csv(HIST, index=False)
    J = rt.judge_with_prev(hist, last)
    # 순매수
    _, fmsg = update_flow(dates, krx) if save else (None, 'flow 그대로')
    ml._FLOW = None; FL = ml.load_flow()
    # 주봉: 사이트 weekly.csv(토요일 날짜) → 월요일 날짜로 바꿔 백테스트 코드에 넣음
    tmp = tempfile.mkdtemp()
    W0 = pd.read_csv(WEEKLY, dtype={'티커': str}, encoding='utf-8-sig')
    W0['주'] = (pd.to_datetime(W0['주']) + pd.Timedelta(days=2)).dt.strftime('%Y-%m-%d')
    for c in ('시가', '고가', '저가', '종가'): W0[c] = W0[c].astype(float)
    W0.to_csv(tmp + '/w.csv', index=False, encoding='utf-8-sig')
    W = ml.update_weekly(df, live=tmp + '/w.csv', base=tmp + '/w.csv', log=tmp + '/log.json')
    wc = ml._week(rt.next_weekday(last)) != ml._week(last)
    TRI, ACC, lastc = ml.weekly_signals(W, wc)
    shutil.rmtree(tmp, ignore_errors=True)
    # 눌림목
    fibver = None
    if J.get('ok'): fibver = '원본' if J['trend_up'] else ('개선판' if J.get('imp_ok') else None)
    E_, F_ = ml.screen_pullback(df, fibver or '원본'); DADJ = ml.adjust_daily(df)
    def cond4(r):
        try:
            ok, known, _ = ml.fib_conditions(r, DADJ)
        except Exception:
            return dict(ok=0, known=0, c=[None] * 4)
        x = DADJ[DADJ['티커'] == r['종목']]; i = list(x['날짜']).index(r['급등일'])
        c1 = r['H'] / r['L'] - 1 > 0.568; c3 = float(x['등락률'].values[i]) >= 29.5
        c2 = c4 = None
        if r['종목'] in FL:
            import bisect
            d, f, ins = FL[r['종목']]; s = bisect.bisect_left(d, r['급등일'])
            if s >= 20 and s < len(d) and d[s] == r['급등일']: c2 = bool(f[s - 20:s].sum() > 0)
            if len(d) > s + 1 and s < len(d): c4 = bool(not (f[s + 1:].sum() > 0 and ins[s + 1:].sum() > 0))
        return dict(ok=int(ok), known=int(known), c=[bool(c1), c2, bool(c3), c4], 폭=round(r['H'] / r['L'] - 1, 4))
    R = lambda v: int(round(float(v)))
    def pull(r):
        return dict(tk=r['종목'], 급등일=r['급등일'], L=R(r['L']), H=R(r['H']), l5=R(r['l5']), l6=R(r['l6']), l7=R(r['l7']),
                    종가=R(r['종가']), 대장주=bool(r['대장주']), 열림=bool(r['cond']), 조건=cond4(r))
    nxt = rt.next_weekday(last)
    T = [dict(tk=t['종목'], 돌파주=t['돌파주'], 매수가=R(t['매수가']), 종가=R(t['종가']), 돌파폭=round(t['brk'], 4), 기한=t['기한'], 체결주=t['매수됨'],
              조건=tri_conditions(t, FL)) for t in TRI if nxt <= t['기한'] or t['매수됨']]
    A = [dict(tk=a['종목'], 신호주=a['신호주'], 매수가=R(a['매수가']), 종가=R(a['종가']), 윗꼬리=round(a['wick'], 3), 고점비=round(a['pos52'], 3), 급등봉=a['급등봉']) for a in ACC]
    out = dict(asof=last, next_day=nxt, made=pd.Timestamp.now(tz='Asia/Seoul').strftime('%Y-%m-%d %H:%M'), week_complete=bool(wc), last_week=lastc,
               flow_last=FL.get('_last'), fibver=fibver,
               regime={k: J.get(k) for k in ('ok', 'msg', 'asof', 'trend_up', 'rel_ma60', 'm5', 'm5_ew', 'imp_ok', 'fomc_tomorrow', 'best', 'methods', 'reasons', 'notes', 'changed', 'line', 'strength')},
               E=[pull(r) for r in E_], F=[pull(r) for r in F_], T=T, A=A)
    tks = {x['tk'] for k in ('E', 'F', 'T', 'A') for x in out[k]}
    out['names'] = {tk: names[tk] for tk in sorted(tks) if tk in names}
    def clean(o):
        if isinstance(o, dict): return {k: clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)): return [clean(v) for v in o]
        if isinstance(o, (np.bool_,)): return bool(o)
        if isinstance(o, (np.integer,)): return int(o)
        if isinstance(o, (np.floating, float)): return None if np.isnan(o) else round(float(o), 5)
        return o
    out = clean(out)
    if save:
        with open(OUT, 'w', encoding='utf-8') as f: json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(last, fmsg, '| E', len(out['E']), 'F', len(out['F']), 'T', len(T), 'A', len(A), '| 장세', J.get('best'))
    return out


if __name__ == '__main__':
    build()
