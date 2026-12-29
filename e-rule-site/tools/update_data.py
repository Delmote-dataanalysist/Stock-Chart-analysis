"""E규칙 사이트 데이터 자동 갱신 (GitHub Actions에서 실행).

하는 일
1. e-rule-site/data/latest.csv 의 마지막 날짜 뒤로, 오늘(한국 시간)까지 빠진 거래일을 KRX(pykrx)에서 받는다.
2. latest.csv 에 더하고 최근 33거래일만 남긴다 (사이트의 '+ 하루치 추가'와 같은 방식).
3. data/weekly.csv 에 최근 주봉을 일봉으로 다시 계산해 넣는다 (같은 주는 바꿈).
새 거래일이 없으면 파일을 건드리지 않는다. KRX에서 아는 거래일 데이터조차 못 받으면 실패로 끝낸다.
필요: 저장소 Secrets 에 KRX_ID, KRX_PW (한국거래소 정보데이터시스템 계정).
"""
import os, sys, time, socket
from datetime import datetime, timedelta, timezone
import pandas as pd

KEEP_DAYS = 33
MIN_ROWS = 2000                      # 하루 전 종목이 이보다 적으면 잘못 받은 것으로 봄
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
LATEST = os.path.join(DATA, "latest.csv")
WEEKLY = os.path.join(DATA, "weekly.csv")
COLS = ["티커", "시가", "고가", "저가", "종가", "거래량", "거래대금", "등락률", "시가총액", "날짜", "시장", "종목명"]
KST = timezone(timedelta(hours=9))
socket.setdefaulttimeout(30)

if not (os.environ.get("KRX_ID") and os.environ.get("KRX_PW")):
    sys.exit("KRX_ID / KRX_PW 가 없어요. 저장소 Settings > Secrets and variables > Actions 에 넣어 주세요.")
from pykrx import stock  # noqa: E402  (로그인 정보를 넣은 뒤에 불러와야 함)


def call(fn, *a, **k):
    for i in range(4):
        try:
            return fn(*a, **k)
        except Exception as e:  # 잠깐 끊기는 경우가 있어 다시 시도
            print("  다시 시도", i + 1, "-", type(e).__name__, e)
            time.sleep(5 * (i + 1))
    raise RuntimeError("계속 실패했어요: " + fn.__name__)


def fetch_day(ds):
    """ds(YYYYMMDD) 하루 전 종목. 휴장일이면 None."""
    o = call(stock.get_market_ohlcv_by_ticker, ds, market="ALL")
    if o is None or o.empty or "거래량" not in o or o["거래량"].sum() == 0:
        return None
    if "시가총액" not in o.columns:
        cap = call(stock.get_market_cap_by_ticker, ds, market="ALL")
        o = o.join(cap[["시가총액"]], how="left")
    mk = {}
    for m in ["KOSPI", "KOSDAQ", "KONEX"]:
        for t in call(stock.get_market_ticker_list, ds, market=m) or []:
            mk[t] = m
    o.index.name = "티커"
    o = o.reset_index()
    o["티커"] = o["티커"].astype(str).str.zfill(6)
    o["시장"] = o["티커"].map(mk).fillna("")
    o["날짜"] = f"{ds[:4]}-{ds[4:6]}-{ds[6:]}"
    return o


def main():
    old = pd.read_csv(LATEST, dtype={"티커": str, "날짜": str, "시장": str, "종목명": str}, encoding="utf-8-sig")
    old["티커"] = old["티커"].str.zfill(6)
    last = old["날짜"].max()
    names = dict(zip(old["티커"], old["종목명"].fillna("")))
    now = datetime.now(KST)
    today = now.date()
    print("지금 데이터 마지막 날:", last, "| 오늘(한국):", today)

    # 빠진 평일 (최대 10일)
    d = datetime.strptime(last, "%Y-%m-%d").date() + timedelta(days=1)
    days = []
    while d <= today and len(days) < 10:
        if d.weekday() < 5:
            days.append(d.strftime("%Y%m%d"))
        d += timedelta(days=1)
    if not days:
        print("받을 날이 없어요 (이미 오늘까지 있음).")
        return 0

    prev_close = old[old["날짜"] == last].set_index("티커")["종가"]
    got = []
    for ds in days:
        o = fetch_day(ds)
        if o is None:
            print(ds, "데이터 없음 (휴장일이거나 아직 집계 전)")
            continue
        if len(o) < MIN_ROWS:
            print(ds, f"종목이 {len(o)}개뿐이라 건너뜀")
            continue
        cur = o.set_index("티커")["종가"]
        same = cur.reindex(prev_close.index).dropna()
        if len(same) > 100 and (same == prev_close.reindex(same.index)).mean() > 0.98:
            print(ds, "앞날과 종가가 같아 휴장일 데이터로 보고 건너뜀")
            continue
        print(ds, len(o), "종목 받음")
        got.append(o)
        prev_close = cur
        time.sleep(1)

    if not got:
        # 이미 있는 거래일로 접속 자체를 확인 → 이것도 비면 KRX 접속/로그인 문제
        chk = fetch_day(last.replace("-", ""))
        if chk is None or len(chk) < MIN_ROWS:
            sys.exit("KRX에서 이미 있는 거래일 데이터도 받지 못했어요. 로그인 정보(Secrets)나 KRX 접속을 확인해야 해요.")
        print("KRX 접속은 정상이고, 새 거래일이 아직 없어요. 파일은 그대로 둬요.")
        return 0

    new = pd.concat(got, ignore_index=True)
    miss = [t for t in new["티커"].unique() if not names.get(t)]
    for t in miss:
        names[t] = call(stock.get_market_ticker_name, t) or ""
    new["종목명"] = new["티커"].map(names).fillna("")
    for c in ["시가", "고가", "저가", "종가", "거래량", "거래대금", "시가총액"]:
        new[c] = pd.to_numeric(new[c], errors="coerce").fillna(0).astype("int64")
    new["등락률"] = pd.to_numeric(new["등락률"], errors="coerce").fillna(0).round(2)
    new = new[COLS]

    allr = pd.concat([old[~old["날짜"].isin(new["날짜"].unique())][COLS], new], ignore_index=True)
    keep = sorted(allr["날짜"].unique())[-KEEP_DAYS:]
    allr = allr[allr["날짜"].isin(keep)].sort_values(["날짜", "티커"])
    allr.to_csv(LATEST, index=False, encoding="utf-8-sig")
    print("latest.csv 저장:", keep[0], "~", keep[-1], f"({len(keep)}거래일, {len(allr)}행)")

    update_weekly(allr)
    return 0


def update_weekly(daily):
    """weekly.csv 의 '주' 열은 그 주 월요일 이틀 전(토요일) 날짜. 일봉이 그 주 처음부터 있는 주만 다시 계산해 넣는다."""
    if not os.path.exists(WEEKLY):
        print("weekly.csv 가 없어 주봉은 건너뜀")
        return
    d = daily[daily["거래량"] > 0].copy()
    dt = pd.to_datetime(d["날짜"])
    d["월"] = (dt - pd.to_timedelta(dt.dt.weekday, unit="D")).dt.strftime("%Y-%m-%d")
    first = pd.Timestamp(daily["날짜"].min())
    first_mon = (first.date() - timedelta(days=first.weekday())).strftime("%Y-%m-%d")
    if first.weekday() != 0:
        d = d[d["월"] > first_mon]                    # 앞이 잘린 첫 주는 빼기
    d = d.sort_values(["티커", "날짜"])
    g = d.groupby(["티커", "월"], sort=False)
    wk = pd.DataFrame({"시가": g["시가"].first(), "고가": g["고가"].max(), "저가": g["저가"].min(),
                       "종가": g["종가"].last(), "거래대금": g["거래대금"].sum(), "시가총액": g["시가총액"].last()}).reset_index()
    wk["주"] = [(datetime.strptime(m, "%Y-%m-%d") - timedelta(days=2)).strftime("%Y-%m-%d") for m in wk["월"]]
    wk = wk[["티커", "주", "시가", "고가", "저가", "종가", "거래대금", "시가총액"]]

    w = pd.read_csv(WEEKLY, dtype={"티커": str, "주": str}, encoding="utf-8-sig")
    w["티커"] = w["티커"].str.zfill(6)
    key = set(zip(wk["티커"], wk["주"]))
    w = w[[k not in key for k in zip(w["티커"], w["주"])]]
    out = pd.concat([w, wk], ignore_index=True).sort_values(["티커", "주"])
    out.to_csv(WEEKLY, index=False, encoding="utf-8-sig")
    print("weekly.csv 저장: 주", wk["주"].min(), "~", wk["주"].max(), "다시 계산")


if __name__ == "__main__":
    sys.exit(main())
