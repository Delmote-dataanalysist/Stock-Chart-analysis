"""오늘의 장세 판단 (내일 매수 기준). 백테스트에서 찾은 규칙만 씀. 매수 추천이 아니라 매매법 고르기 참고.
사용:
  python3 -I regime_today.py --latest latest.csv            # 히스토리에 오늘까지 더하고 마지막 날 판단
  python3 -I regime_today.py --asof 2025-04-07              # 히스토리만으로 과거 날 판단
  python3 -I regime_today.py --build <long_dir>             # 처음 한 번: 2021-11~ 일봉으로 히스토리 만들기
  옵션 --json out.json (알림용 결과), --hist (히스토리 파일 경로)
히스토리: data/market_regime_history.csv (날짜, cw=전 종목 시총가중 하루 수익률, up15=15%+ 종목 수, lim=상한가 수, n=종목 수).
60일선 판단에 60거래일 넘는 기록이 필요해서 latest.csv(약 35일)만으로는 안 되고, 이 파일을 계속 이어 붙여요.

규칙 (근거는 매매법_최적화_시장상태·매매법_외부요인_영향 엑셀):
 1) 지수(전 종목 시총가중)가 60일 평균 위: 눌림목 원래 규칙(피보나치 원본·후보 E·D)과 삼각수렴 되돌림이 잘 맞았음
    아래: 피보나치 개선판(직전 5일 시장 -0.6% 이하일 때만 매수, +7% 익절, 최대 5일)만 버팀, 삼각수렴 되돌림은 약함
    → 60일선 근처에서 판단이 자주 바뀌지 않게, 위/아래가 바뀌려면 평균보다 1% 넘게 넘어서야 함(--band로 조정)
 2) 직전 5일 시장 +3% 넘게 상승: 눌림목(E·D·피보나치) 모두 약했음 → 신규 매수 줄이기
    -3% 넘게 하락: 눌림목이 오히려 강했음
 3) 다음 장이 FOMC 발표 다음 한국 거래일: 후보 E·D 신규 매수가 약했음 → 쉬기
"""
import sys, os, glob, json, argparse
from datetime import date, timedelta
import pandas as pd, numpy as np
HERE=os.path.dirname(os.path.abspath(__file__))
HIST_DEFAULT=os.path.join(HERE,'..','data','market_regime_history.csv')
# 미국 연준 발표일(회의 둘째 날, 미국 날짜). 2027은 연준이 '잠정'으로 올린 날짜 → 해마다 연준 누리집에서 확인해 더하기
FOMC=['2022-01-26','2022-03-16','2022-05-04','2022-06-15','2022-07-27','2022-09-21','2022-11-02','2022-12-14','2023-02-01','2023-03-22','2023-05-03','2023-06-14','2023-07-26','2023-09-20','2023-11-01','2023-12-13','2024-01-31','2024-03-20','2024-05-01','2024-06-12','2024-07-31','2024-09-18','2024-11-07','2024-12-18','2025-01-29','2025-03-19','2025-05-07','2025-06-18','2025-07-30','2025-09-17','2025-10-29','2025-12-10','2026-01-28','2026-03-18','2026-04-29','2026-06-17','2026-07-29','2026-09-16','2026-10-28','2026-12-09',
      '2027-01-27','2027-03-17','2027-04-28','2027-06-09','2027-07-28','2027-09-15','2027-10-27','2027-11-17']
IMP_M5=-0.0060573   # 피보나치 개선판 조건 (opt_main.py가 2022~24에서 고른 값)
def daily_stats(df):
    df=df.copy(); df['티커']=df['티커'].astype(str).str.zfill(6)
    df=df[(df['거래량']>0)&(df['시가']>0)].drop_duplicates(['티커','날짜']).sort_values(['티커','날짜'])
    df['pcap']=df.groupby('티커')['시가총액'].shift()
    df['r']=(df['등락률']/100).clip(-0.3,0.3)
    first=df['날짜'].min()
    g=df[df['pcap'].notna()].assign(w=lambda x:x['r']*x['pcap']).groupby('날짜')
    a=pd.DataFrame(dict(cw=g['w'].sum()/g['pcap'].sum()))
    a['ew']=df.groupby('날짜')['r'].mean()   # 전 종목 단순평균(±30% 자름): 피보나치 개선판의 '직전 5일 시장' 기준
    h=df.groupby('날짜').agg(up15=('등락률',lambda s:int((s>=15).sum())),lim=('등락률',lambda s:int((s>=29.5).sum())),n=('티커','size'))
    out=h.join(a,how='left'); out=out[out.index>first]   # 첫날은 전날 시총이 없어 지수 수익률 계산 불가
    return out.reset_index()[['날짜','cw','ew','up15','lim','n']]
def load_hist(p):
    if not os.path.exists(p): return pd.DataFrame(columns=['날짜','cw','ew','up15','lim','n'])
    return pd.read_csv(p,dtype={'날짜':str})
def merge(hist,new):
    h=pd.concat([hist[~hist['날짜'].isin(new['날짜'])],new]).sort_values('날짜').reset_index(drop=True)
    return h
# 날짜가 해마다 같은 휴장일(설·추석·대체휴일·선거일은 해마다 달라 빠져 있음 → 필요하면 KRX_HOLIDAYS에 더하기)
FIXED_HOLIDAYS={'01-01','03-01','05-05','06-06','08-15','10-03','10-09','12-25','12-31'}
KRX_HOLIDAYS=set()
def next_weekday(d):
    """다음 거래일(주말·고정 휴장일 건너뜀)."""
    x=date.fromisoformat(d)+timedelta(days=1)
    while x.weekday()>=5 or x.isoformat()[5:] in FIXED_HOLIDAYS or x.isoformat() in KRX_HOLIDAYS: x+=timedelta(days=1)
    return x.isoformat()
def judge(hist,asof=None,band=0.01):
    h=hist.dropna(subset=['cw']).sort_values('날짜').reset_index(drop=True)
    if asof: h=h[h['날짜']<=asof].reset_index(drop=True)
    if len(h)<65: return dict(ok=False,msg='60일선 판단에 쓸 기록이 65거래일 미만이에요.')
    idx=(1+h['cw']).cumprod(); ma=idx.rolling(60).mean(); rel=idx/ma-1
    # 밴드: 위→아래는 평균보다 band 넘게 아래로, 아래→위는 band 넘게 위로 갔을 때만 바뀜
    st=None; states=[]
    for v in rel:
        if np.isnan(v): states.append(None); continue
        if st is None: st=v>0
        elif st and v<-band: st=False
        elif (not st) and v>band: st=True
        states.append(st)
    i=len(h)-1; d=h['날짜'].iloc[i]
    up=states[i]; m5=idx.iloc[i]/idx.iloc[i-5]-1
    eidx=(1+h['ew'].fillna(0)).cumprod(); m5e=eidx.iloc[i]/eidx.iloc[i-5]-1   # 백테스트의 개선판 조건과 같은 단순평균 지수
    surge20=h['up15'].iloc[i-19:i+1].mean(); vol20=h['cw'].iloc[i-19:i+1].std()
    nd=next_weekday(d); fomc=[f for f in FOMC if d<=f<nd]
    gap_days=(pd.to_datetime(h['날짜'].iloc[-1])-pd.to_datetime(h['날짜'].iloc[-2])).days
    # 판단: 매매법마다 '좋음 / 보통 / 약함 / 쉬기'와 근거의 세기(두 기간 모두 맞음 / 2022~24 위주)
    M={'피보나치 원본':'보통','후보 E':'보통','후보 D':'보통','피보나치 개선판':'쉬기','삼각수렴 되돌림':'보통','로또봉 개선판':'보통'}
    reasons=[]; notes=[]
    if up:
        reasons.append(f'지수가 60일 평균보다 {rel.iloc[i]:+.1%} 위')
        for k in ('피보나치 원본','후보 E','후보 D'): M[k]='좋음'
        M['삼각수렴 되돌림']='좋음'; M['로또봉 개선판']='좋음'   # 로또봉: 60일선 위 거래당 +1.7%, 아래 +0.8% (전체 기간 기준, 참고)
        if m5>=0.03:
            for k in ('피보나치 원본','후보 E','후보 D','삼각수렴 되돌림'): M[k]='쉬기'
            reasons.append(f'직전 5일 시장 {m5:+.1%}(크게 오른 뒤엔 눌림목이 약했음)')
            best='신규 매수는 줄이고 보유 종목 관리'; strength='두 기간 모두 맞음'
        else:
            if m5<=-0.03: reasons.append(f'직전 5일 시장 {m5:+.1%}(크게 빠진 뒤엔 눌림목이 더 강했음)')
            best='눌림목 원래 규칙(피보나치 원본·후보 E·D)'; strength='두 기간 모두 맞음'
            notes.append('주봉 삼각수렴 되돌림 신호가 있으면 함께 볼 만해요(60일선 위에서 더 나았음)')
    else:
        reasons.append(f'지수가 60일 평균보다 {rel.iloc[i]:+.1%} 아래')
        M['삼각수렴 되돌림']='쉬기'
        for k in ('피보나치 원본','후보 E','후보 D'): M[k]='약함'
        if m5e<=IMP_M5:
            M['피보나치 개선판']='좋음'
            reasons.append(f'직전 5일 시장(종목 단순평균) {m5e:+.1%}로 개선판 매수 조건(-0.6% 이하)에 맞음')
            best='피보나치 개선판'; notes.append('피보나치 개선판: 0.5·0.618 분할 매수, +7% 익절, 종가가 0.786 아래면 매도, 최대 5일')
        else:
            reasons.append(f'직전 5일 시장(종목 단순평균) {m5e:+.1%}로 개선판 조건(-0.6% 이하) 아님')
            best='쉬어 가기'; notes.append('직전 5일 시장(종목 단순평균)이 -0.6% 이하로 내려오면 피보나치 개선판 조건이 돼요')
        strength='2022~24엔 잘 맞았고 2025~26엔 이런 날이 적어 근거가 약함'
    if fomc:
        M['후보 E']='쉬기'; M['후보 D']='쉬기'
        reasons.append('다음 장은 미국 FOMC 결과가 나온 뒤 첫 장(E·D가 약했음)')
    line={'쉬어 가기':'다음 장은 새로 사기보다 쉬어 가는 게 나아 보여요.','신규 매수는 줄이고 보유 종목 관리':'다음 장은 새로 사기보다 보유 종목 관리가 나아 보여요.'}.get(best,f"다음 장은 {best}이 더 맞아 보여요.")
    return dict(ok=True,asof=d,next_day=nd,trend_up=bool(up),rel_ma60=float(rel.iloc[i]),m5=float(m5),m5_ew=float(m5e),imp_ok=bool(m5e<=IMP_M5),surge20=float(surge20),vol20=float(vol20),
        fomc_tomorrow=bool(fomc),best=best,methods=M,strength=strength,reasons=reasons,notes=notes,line=line,
        warn=' '.join(w for w in [(f'기록 마지막 두 날짜 사이가 {gap_days}일이에요. 빠진 날이 있는지 확인해 주세요.' if gap_days>5 else ''),
             ('FOMC 날짜 목록이 곧 끝나요. 연준 누리집에서 다음 해 날짜를 더해 주세요.' if d>max(FOMC)[:4]+'-09-30' else '')] if w))
def judge_with_prev(hist,asof=None,band=0.01):
    """어제 판단과 비교해 바뀐 점을 붙임 (매일 판단이 자주 바뀌어 헷갈리는 문제 대응)."""
    j=judge(hist,asof,band)
    if not j['ok']: return j
    h=hist.dropna(subset=['cw']).sort_values('날짜'); prev_days=h[h['날짜']<j['asof']]['날짜']
    j['changed']=''
    if len(prev_days):
        p=judge(hist,prev_days.iloc[-1],band)
        if p.get('ok') and p['best']!=j['best']:
            j['changed']=f"(어제 판단: {p['best']})"
    return j
def text(j):
    if not j['ok']: return j['msg']
    s=[j['line']+(' '+j['changed'] if j.get('changed') else ''),'근거: '+', '.join(j['reasons'])+f" (근거 세기: {j['strength']})"]
    s.append('매매법별: '+' · '.join(f'{k} {v}' for k,v in j['methods'].items()))
    s+=j['notes']
    if j['warn']: s.append('확인 필요: '+j['warn'])
    return '\n'.join(s)
if __name__=='__main__':
    ap=argparse.ArgumentParser(); ap.add_argument('--latest'); ap.add_argument('--hist',default=HIST_DEFAULT); ap.add_argument('--asof'); ap.add_argument('--json'); ap.add_argument('--build'); ap.add_argument('--band',type=float,default=0.01)
    a=ap.parse_args()
    if a.build:
        df=pd.concat([pd.read_csv(f,dtype={'티커':str},encoding='utf-8-sig') for f in sorted(glob.glob(a.build+'/전종목_일봉_*.csv'))])
        h=daily_stats(df); h.to_csv(a.hist,index=False); print('히스토리',len(h),h['날짜'].min(),h['날짜'].max()); sys.exit()
    hist=load_hist(a.hist)
    if a.latest:
        new=daily_stats(pd.read_csv(a.latest,dtype={'티커':str},encoding='utf-8-sig'))
        hist=merge(hist,new); hist.to_csv(a.hist,index=False)
    j=judge_with_prev(hist,a.asof,a.band)
    print(text(j))
    if a.json: json.dump(j,open(a.json,'w'),ensure_ascii=False,indent=1)
