"""저녁 알림용: 피보나치·삼각수렴 되돌림·로또봉(매집봉) 후보와 보유 종목 관리. 규칙은 백테스트(opt_*.py)와 같음.
- 피보나치: 후보 E와 진입이 같음(급등 뒤 0.5 라인). screen_e 결과에 0.618·0.786 라인과 청산을 붙임.
  원본(지수 60일선 위): 0.5·0.618 반씩, 평단 +10% 익절, 종가가 0.786 아래면 종가 매도, 최대 20거래일
  개선판(60일선 아래 + 직전 5일 시장(종목 단순평균) -0.6% 이하): 같은 매수, +7% 익절, 최대 5거래일
- 삼각수렴 되돌림(주봉): 돌파 주 종가가 윗선보다 4% 이내 위 → 다음 4주 안에 돌파 주 저가 지정가 매수, +10% / -10% / 최대 12주
- 로또봉 개선판(주봉): 기본 신호 + 급등봉 윗꼬리 25% 이하 + 신호 주 종가가 52주 고점의 83% 이상 → 신호 주 종가 매수(실제로는 다음 주 첫 장), +15% / -10% / 최대 4주
주봉은 data/weekly/전종목_주봉_live.csv를 latest.csv로 매일 이어 붙여 씀(update_weekly)."""
import os, json
import pandas as pd, numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); DATA=os.path.join(HERE,'..','data')
WEEKLY_BASE=os.path.join(DATA,'weekly','전종목_주봉_2111_2612_보정.csv')
WEEKLY_LIVE=os.path.join(DATA,'weekly','전종목_주봉_live.csv')
ADJ_LOG=os.path.join(DATA,'weekly','주봉_분할보정_기록.json')
WEEKLY_WARN=''
TRI_BRK=0.039694; ACC_WICK=0.253256; ACC_POS52=0.825949
def won(v): return f"{int(round(v)):,}"
# ---------- 일봉 전처리 (screen_e와 같음)
def adjust_daily(df):
    df=df.copy(); df['티커']=df['티커'].astype(str).str.zfill(6)
    df=df[(df['거래량']>0)&(df['시가']>0)].drop_duplicates(['티커','날짜']).sort_values(['티커','날짜'])
    df['pc']=df.groupby('티커')['종가'].shift()
    df['k']=(df['pc']*(1+df['등락률']/100)/df['종가']).where(df['pc'].notna(),1.0)
    df.loc[(df['k']-1).abs()<=0.03,'k']=1.0
    df['inv']=1/df['k']; df['rc']=df[::-1].groupby('티커')['inv'].cumprod()[::-1]; df['fac']=df['rc']/df['inv']
    for c in ['시가','고가','저가','종가']: df[c]=df[c]*df['fac']
    return df
# ---------- 피보나치: screen_e 결과에 라인·청산 붙이기
def fib_from_e(scr,regime):
    """scr: screen_e의 결과(대기·관찰 줄). regime: regime_today.judge 결과."""
    rows=[]
    if scr is None or not len(scr): return rows
    up=regime.get('trend_up'); imp=regime.get('imp_ok')
    ver='원본' if up else ('개선판' if imp else None)
    for _,r in scr.iterrows():
        if not str(r['상태']).startswith('대기'): continue
        L,H=float(r['저점L']),float(r['고점H']); rng=H-L
        l5,l6,l7=H-0.5*rng,H-0.618*rng,H-0.786*rng
        rows.append(dict(종목=r['종목'],ver=ver,l5=l5,l6=l6,l7=l7,tp=(0.10 if ver=='원본' else 0.07),days=(20 if ver=='원본' else 5),dist=r['매수가까지']))
    return rows
# ---------- 주봉 이어 붙이기
def _week(d): d=pd.Timestamp(d); return (d-pd.Timedelta(days=d.weekday())).strftime('%Y-%m-%d')
def update_weekly(latest_df,live=WEEKLY_LIVE,base=WEEKLY_BASE,log=ADJ_LOG):
    """latest.csv(약 35거래일)로 주봉을 만들어, 첫 주(앞부분이 잘렸을 수 있음)를 뺀 나머지 주를 갈아 끼움.
    분할·병합이 latest 기간 안에 있으면 그 앞 주봉 가격을 같은 비율로 한 번만 고침(기록 파일로 중복 방지). 반환: 주봉 DataFrame"""
    W=pd.read_csv(live if os.path.exists(live) else base,dtype={'티커':str},encoding='utf-8-sig')
    W['티커']=W['티커'].str.zfill(6)
    d=adjust_daily(latest_df); d['주']=d['날짜'].map(_week)
    first_week=_week(d['날짜'].min())
    global WEEKLY_WARN
    lastw=W['주'].max(); WEEKLY_WARN=''
    if lastw<first_week: WEEKLY_WARN=f'주봉 기록이 {lastw} 주에서 끊겨 latest.csv와 이어지지 않아요. 주봉 파일을 다시 만들어야 해요.'
    done=set(map(tuple,json.load(open(log)))) if os.path.exists(log) else set()
    sp=d[d['k']!=1.0][['티커','날짜']]
    fac0=d.groupby('티커')['fac'].first()
    for tk,dt in sp.itertuples(index=False):
        if (tk,dt) in done: continue
        f=float(fac0.get(tk,1.0)); m=(W['티커']==tk)&(W['주']<=first_week)
        for c in ['시가','고가','저가','종가']: W.loc[m,c]=W.loc[m,c]*f
        done.add((tk,dt))
    g=d[d['주']>first_week].groupby(['티커','주'])
    NW=pd.DataFrame(dict(시가=g['시가'].first(),고가=g['고가'].max(),저가=g['저가'].min(),종가=g['종가'].last(),거래대금=g['거래대금'].sum(),시가총액=g['시가총액'].last())).reset_index()
    # 같은 종목의 latest 기간 주봉도 분할 이후 기준이므로, 이어 붙이는 앞 주봉과 기준이 맞음
    W=pd.concat([W[~((W['주']>first_week)&W['티커'].isin(NW['티커']))],NW]).sort_values(['티커','주']).reset_index(drop=True)
    W.to_csv(live,index=False,encoding='utf-8-sig'); json.dump(sorted(done),open(log,'w'))
    return W
# ---------- 주봉 신호 (opt_weekly_events.py와 같은 계산)
def _rows(W):
    data={}
    for tk,g in W.groupby('티커'):
        rows=[dict(w=str(w)[:10],o=o,h=h,l=l,c=c,v=v,cap=cp) for w,o,h,l,c,v,cp in zip(g['주'],g['시가'],g['고가'],g['저가'],g['종가'],g['거래대금'],g['시가총액'])]
        cut=0
        for i in range(1,len(rows)):
            if abs(rows[i]['o']/rows[i-1]['c']-1)>0.30: cut=i
        data[tk]=rows[cut:]
    return data
def _ma(c,t,n): return sum(c[t-n+1:t+1])/n if t-n+1>=0 else None
def _line(p1,p2,t): return p1[1]+(p2[1]-p1[1])*(t-p1[0])/(p2[0]-p1[0])
def _mkt(data):
    from collections import defaultdict
    wk=defaultdict(list)
    for rows in data.values():
        for i in range(1,len(rows)): wk[rows[i]['w']].append(max(-0.5,min(0.5,rows[i]['c']/rows[i-1]['c']-1)))
    ws=sorted(wk); idx=[]; v=1.0
    for w in ws: v*=1+sum(wk[w])/len(wk[w]); idx.append(v)
    return {w:(i>=9 and idx[i]>sum(idx[i-9:i+1])/10) for i,w in enumerate(ws)}
def weekly_signals(W,week_complete):
    """반환: (삼각수렴 되돌림 대기 목록, 로또봉 신호 목록, 마지막 완성 주)
    week_complete: 주봉 마지막 줄이 완성된 주인지(오늘이 그 주의 마지막 거래일인지)."""
    data=_rows(W); TRI=[]; ACC=[]
    allw=sorted(W['주'].unique()); lastc=allw[-1] if week_complete else allw[-2]
    for tk,rows in data.items():
        n=len(rows)
        if n<10: continue
        c=[r['c'] for r in rows]
        tc=max(i for i,r in enumerate(rows) if r['w']<=lastc) if rows[0]['w']<=lastc else None
        if tc is None: continue
        # 삼각수렴: 돌파 주 t가 최근 4개 완성 주 안 (다음 4주가 매수 기간)
        for t in range(max(5,tc-3),tc+1):
            r=rows[t]
            if r['cap']<8e10: continue
            m=[_ma(c,t,k) for k in (5,10,20,60)]
            if None in m or not all(m[i]>m[i+1] for i in range(3)): continue
            ph=[(i,rows[i]['h']) for i in range(max(2,t-26),t-1) if rows[i]['h']>max(x['h'] for x in rows[i-2:i]+rows[i+1:i+3])]
            pl=[(i,rows[i]['l']) for i in range(max(2,t-26),t-1) if rows[i]['l']<min(x['l'] for x in rows[i-2:i]+rows[i+1:i+3])]
            if len(ph)<2 or len(pl)<2: continue
            h1,h2=ph[-2],ph[-1]; l1,l2=pl[-2],pl[-1]
            if not (h2[1]<h1[1] and l2[1]>l1[1]): continue
            up=_line(h1,h2,t); lo=_line(l1,l2,t)
            if up<=lo or any(c[k]<_line(l1,l2,k) for k in range(l2[0]+1,t+1)): continue
            if not (c[t]>up and c[t-1]<=_line(h1,h2,t-1)): continue
            brk=c[t]/up-1
            if brk>TRI_BRK: continue
            bl=r['l']; after=rows[t+1:t+5]   # 매수 기간: 돌파 다음 4주(진행 중인 이번 주 포함)
            hit=next((x for x in after if x['l']<=bl),None)
            deadline=(pd.Timestamp(r['w'])+pd.Timedelta(weeks=4,days=4)).strftime('%Y-%m-%d')   # 4주 뒤 금요일
            if hit is None and len(after)>=4 and (rows[-1]['w']>after[3]['w'] or week_complete): continue   # 매수 기간 끝남
            TRI.append(dict(종목=tk,돌파주=r['w'],매수가=bl,종가=c[-1],brk=brk,기한=deadline,매수됨=hit['w'] if hit else None))
        # 로또봉 기본 신호(8주 간격) → 마지막 완성 주 신호만
        last=-99
        for t in range(61,tc+1):
            r=rows[t]
            if r['cap']<3e11 or t-last<8: continue
            m20,m60=_ma(c,t,20),_ma(c,t,60)
            if not (c[t]>m20 and c[t]>m60 and c[t-1]>_ma(c,t-1,20) and c[t-1]>_ma(c,t-1,60)): continue
            sp=None
            for s in range(t,t-9,-1):
                a=sum(x['v'] for x in rows[s-20:s])/20
                if a>0 and rows[s]['v']>=3*a and rows[s]['v']>=3e10: sp=s; break
            if sp is None: continue
            sl=rows[sp]['l']
            if any(c[j]<sl for j in range(sp+1,t+1)): continue
            last=t
            if t!=tc: continue
            R=rows[sp]; bh=max(x['h'] for x in rows[t-52:t])
            wick=(R['h']-max(R['o'],R['c']))/(R['h']-R['l']) if R['h']>R['l'] else 0
            pos52=c[t]/bh
            if wick<=ACC_WICK and pos52>=ACC_POS52:
                ACC.append(dict(종목=tk,신호주=r['w'],매수가=c[t],종가=c[-1],wick=wick,pos52=pos52,급등봉=R['w']))
    return TRI,ACC,lastc
# ---------- 보유 종목: 매매법 읽기
def method_of(p):
    s=' '.join(str(p.get(k,'')) for k in ('매매법','메모') if pd.notna(p.get(k)))
    if '삼각' in s: return '삼각수렴 되돌림'
    if '로또' in s or '매집' in s: return '로또봉'
    if '피보' in s: return '피보나치 개선판' if '개선' in s else '피보나치 원본'
    return '후보 E'
def evaluate_other(df_adj,W,p,meth):
    """후보 E가 아닌 보유 종목 한 줄 평가. 반환 (구분, 문장) 구분: stop/add/hold/done/miss"""
    tk=str(p['티커']).zfill(6); x=df_adj[df_adj['티커']==tk].sort_values('날짜').reset_index(drop=True)
    nm=p.get('종목명') if pd.notna(p.get('종목명')) and str(p.get('종목명')).strip() else tk
    if x.empty: return 'miss',f"- [{meth}] {nm}({tk}): 오늘 데이터에 없음"
    b1=float(p['매수가']); q1=int(float(p['수량'])); d0=str(p['매수일']); r=x.iloc[-1]; cl=r['종가']
    held=int((x['날짜']>d0).sum())
    if meth.startswith('피보나치'):
        # 매수일 전 15거래일 안의 급등(15%+)으로 라인 다시 계산
        i0=x.index[x['날짜']>=d0]
        if not len(i0): return 'miss',f"- [{meth}] {nm}({tk}): 매수일이 자료 기간 밖이에요(라인 계산 불가)"
        t=int(i0[0]); ev=[i for i in range(max(0,t-15),t) if x.loc[i,'등락률']>=15]
        if not ev: return 'miss',f"- [{meth}] {nm}({tk}): 매수일 전 15일 안 급등일을 못 찾아 라인 계산 불가"
        i=ev[-1]; L=x.loc[max(0,i-10):i,'저가'].min(); H=x.loc[i:t-1,'고가'].max(); rng=H-L
        l6,l7=H-0.618*rng,H-0.786*rng
        added=str(p.get('추매여부','')).strip().upper()=='O'
        def _num(v):
            try: v=float(str(v).replace(',','')); return v if v>0 else None
            except (TypeError,ValueError): return None
        a2=_num(p.get('추매가')) or l6; q2=_num(p.get('추매수량')) or q1
        avg=(b1*q1+a2*q2)/(q1+q2) if added else b1
        tp=0.10 if meth=='피보나치 원본' else 0.07; mh=20 if meth=='피보나치 원본' else 5
        if cl<l7: return 'stop',f"- [{meth}] {nm}({tk}) 종가 {won(cl)}원이 0.786 라인 {won(l7)}원 아래예요. 규칙상 정리할 차례예요({cl/avg-1:+.1%})."
        if not added and r['저가']<=l6: return 'add',f"- [{meth}] {nm}({tk}) 오늘 0.618 라인 {won(l6)}원 도달 ✓ 나머지 절반 추가매수 자리예요. 0.786 라인 {won(l7)}원 종가 이탈 때 정리."
        if held>=1 and r['고가']>=avg*(1+tp): return 'done',f"- [{meth}] {nm}({tk}) 익절가 {won(avg*(1+tp))}원(+{tp:.0%}) 도달 · 오늘 고가 {won(r['고가'])}원"
        extra=f" · {held}/{mh}일" + (" · 오늘 종가 정리 대상" if held>=mh else "")
        add=f" · 0.618 추가 {won(l6)}" if not added else ""
        return 'hold',f"- [{meth}] {nm}({tk}) 평균가 {won(avg)} · 종가 {won(cl)} ({cl/avg-1:+.1%}) · 익절 {won(avg*(1+tp))} · 종가가 {won(l7)} 아래면 정리{add}{extra}"
    tp,sl,mw=(0.10,0.10,12) if meth=='삼각수렴 되돌림' else (0.15,0.10,4)
    wk_held=len(set(pd.to_datetime(x.loc[x['날짜']>=d0,'날짜']).dt.to_period('W')))  # 매수 주 포함 주 수
    if meth=='로또봉': wk_held=max(0,wk_held-1)  # 로또봉은 신호 주 종가 매수 → 다음 주부터 셈
    stop=b1*(1-sl); tgt=b1*(1+tp)
    if r['저가']<=stop: return 'stop',f"- [{meth}] {nm}({tk}) 손절가 {won(stop)}원(-{sl:.0%}) 깨짐 · 종가 {won(cl)}원 ({cl/b1-1:+.1%})"
    if r['고가']>=tgt and held>=1: return 'done',f"- [{meth}] {nm}({tk}) 익절가 {won(tgt)}원(+{tp:.0%}) 도달 · 오늘 고가 {won(r['고가'])}원"
    extra=f" · {wk_held}/{mw}주" + (" · 이번 주 마지막 날 종가 정리 대상" if wk_held>=mw else "")
    return 'hold',f"- [{meth}] {nm}({tk}) 매수가 {won(b1)} · 종가 {won(cl)} ({cl/b1-1:+.1%}) · 익절 {won(tgt)} · 손절 {won(stop)}{extra}"
# ---------- 눌림목(후보 E·피보나치) 후보: 백테스트처럼 종목마다 앞 거래가 끝난 뒤의 급등도 다시 봄
def _exit_E(o,h,l,c,t,e0,leader,n):
    pos=[e0]
    for k in range(t,n+1):
        avg=sum(pos)/len(pos)
        if k>t:
            s=None if (leader and len(pos)==1) else avg*0.9
            if s is not None and o[k]<=s: return k
            if o[k]>=avg*1.05: return k
        if leader and len(pos)==1 and l[k]<=e0*0.9: pos.append(e0*0.9); avg=sum(pos)/len(pos)
        s=None if (leader and len(pos)==1) else avg*0.9
        if s is not None and l[k]<=s: return k
        if k>t and h[k]>=avg*1.05: return k
        if k-t>=5: return k
    return None
def _exit_F(o,h,l,c,t,l5,l6,l7,n,tp,mh):
    pos=[min(o[t],l5)]
    if l[t]<=l6: pos.append(min(o[t],l6))
    for k in range(t,n+1):
        avg=sum(pos)/len(pos)
        if k>t:
            if o[k]>=avg*(1+tp): return k
            if len(pos)==1 and l[k]<=l6: pos.append(min(o[k],l6)); avg=sum(pos)/len(pos)
            if h[k]>=avg*(1+tp): return k
        if c[k]<l7: return k
        if k-t>=mh: return k
    return None
def screen_pullback(df,fib_ver=None):
    """반환: (E 대기 목록, 피보나치 대기 목록). 각 항목: 종목, 급등일, L, H, l5, l6, l7, 종가, 대장주, cond.
    latest.csv 기간(약 35거래일) 안에서만 앞 거래를 따라가므로, 기간 앞쪽 일은 모름(드물게 차이)."""
    d=adjust_daily(df); dates=sorted(d['날짜'].unique())
    up15=d[d['등락률']>=15].groupby('날짜').size(); lim=d[d['등락률']>=29.5].groupby('날짜').size()
    s=d[d['등락률']>=15]; lead={dt:set(x.nlargest(5,'시가총액')['티커']) for dt,x in s.groupby('날짜')}
    tp,mh=((0.10,20) if fib_ver=='원본' else (0.07,5))
    OUT={'E':[],'F':[]}
    for tk,x in d.groupby('티커'):
        o,h,l,c,v=[x[k].values for k in ('시가','고가','저가','종가','거래대금')]; chg=x['등락률'].values; cap=x['시가총액'].values; dd=x['날짜'].values; n=len(c)-1
        for meth in ('E','F'):
            if meth=='F' and not fib_ver: continue
            busy=-1
            for i in range(1,n+1):
                if i<=busy: continue
                if not (chg[i]>=15 and 8e10<=cap[i]<2e12 and up15.get(dd[i],0)>=2 and lim.get(dd[i],0)>=1): continue
                L=l[max(0,i-10):i+1].min(); cond=False; ent=None
                for t in range(i+1,n+1):
                    if t>=2 and c[t-1]>c[t-2] and v[t-1]>=8e10: cond=True
                    if t-i>15: break
                    H=h[i:t].max(); l5=H-0.5*(H-L)
                    if cond and l[t]<=l5: ent=t; break
                if ent is not None:
                    H=h[i:ent].max(); rng=H-L; l5,l6,l7=H-0.5*rng,H-0.618*rng,H-0.786*rng
                    k=_exit_E(o,h,l,c,ent,min(o[ent],l5),tk in lead.get(dd[i],set()),n) if meth=='E' else _exit_F(o,h,l,c,ent,l5,l6,l7,n,tp,mh)
                    busy=k if k is not None else n+1   # 아직 보유 중이면 새 후보 없음
                    continue
                if n+1-i>15: busy=i+15; continue
                # 내일 매수 대기 (오늘까지 반영)
                if c[n]>c[n-1] and v[n]>=8e10: cond=True
                H=h[i:n+1].max(); rng=H-L
                OUT[meth].append(dict(종목=tk,급등일=dd[i],L=L,H=H,l5=H-0.5*rng,l6=H-0.618*rng,l7=H-0.786*rng,종가=c[n],대장주=tk in lead.get(dd[i],set()),cond=cond))
                busy=n+1
    return OUT['E'],OUT['F']


# ---- 피보나치 네 조건 (2022~24에서 찾고 2025~26에서 확인: 62%→77%, 64%→75%) ----
FLOW_DIR='/mnt/project-files/fibonacci-backtest/data/flow'
_FLOW=None
def load_flow():
    """data/flow 안의 가장 새 순매수 파일(zip 또는 csv, 열 티커·날짜·외국인·기관)을 읽음. 없으면 빈 dict."""
    global _FLOW
    if _FLOW is not None: return _FLOW
    import glob, zipfile
    fs=sorted(glob.glob(FLOW_DIR+'/*.zip')+glob.glob(FLOW_DIR+'/*.csv'),key=os.path.getmtime)
    fr=[]
    for f in fs:
        try:
            if f.endswith('.zip'):
                z=zipfile.ZipFile(f); n=[x for x in z.namelist() if x.endswith('.csv')][0]; x=pd.read_csv(z.open(n),dtype={'티커':str},encoding='utf-8-sig')
            else: x=pd.read_csv(f,dtype={'티커':str},encoding='utf-8-sig')
            if {'티커','날짜','외국인','기관'}<=set(x.columns): fr.append(x[['티커','날짜','외국인','기관']])
        except Exception: pass
    if not fr: _FLOW={}; return _FLOW
    fl=pd.concat(fr); fl['티커']=fl['티커'].astype(str).str.zfill(6); fl['날짜']=fl['날짜'].astype(str).str[:10]
    fl=fl.drop_duplicates(['티커','날짜'],keep='last').sort_values(['티커','날짜'])
    _FLOW={tk:(list(g['날짜']),g['외국인'].values.astype(float),g['기관'].values.astype(float)) for tk,g in fl.groupby('티커')}
    _FLOW['_last']=fl['날짜'].max()
    return _FLOW
def fib_conditions(r,df_adj):
    """r: screen_pullback 항목. 반환 (맞은 수, 판정 가능한 수, 한 줄 설명)."""
    import bisect
    x=df_adj[df_adj['티커']==r['종목']].sort_values('날짜'); dd=list(x['날짜']); i=dd.index(r['급등일'])
    c1=r['H']/r['L']-1>0.568; c3=float(x['등락률'].values[i])>=29.5
    FL=load_flow(); last=FL.get('_last')
    c2=c4=None
    if r['종목'] in FL:
        d,f,ins=FL[r['종목']]; s=bisect.bisect_left(d,r['급등일'])
        if s>=20 and s<len(d) and d[s]==r['급등일']: c2=f[s-20:s].sum()>0
        e=len(d)
        if e>s+1: c4=not(f[s+1:e].sum()>0 and ins[s+1:e].sum()>0)
    mark=lambda v:'○' if v else ('✕' if v is not None else '?')
    ok=sum(1 for v in (c1,c2,c3,c4) if v); known=sum(1 for v in (c1,c2,c3,c4) if v is not None)
    txt=(f"조건 {ok}/4 · ①급등 폭 {r['H']/r['L']-1:+.0%} {mark(c1)} ②급등 전 20일 외국인 순매수 {mark(c2)} ③급등일 상한가 {mark(c3)} ④되돌림 때 외국인·기관이 함께 사지 않음 {mark(c4)}")
    if known<4: txt+=f" (②④는 순매수 자료{(' '+last[5:].replace('-','/')+'까지') if last else ' 없음'})"
    elif last and last<str(x['날짜'].max()): txt+=f" (④는 순매수 {last[5:].replace('-','/')}까지 기준)"
    return ok,known,txt
