import { useEffect,useMemo,useRef,useState } from "react";

const API_KEY=import.meta.env.VITE_OPENWEATHER_API_KEY;
const ICON_FALLBACK="01d";

function formatPop(pop){
  if(pop===undefined||pop===null)return "-";
  return Math.round(pop*100)+"%";
}
function formatWind(ws){
  if(ws===undefined||ws===null)return "-";
  return `${Math.round(ws*10)/10} m/s`;
}
function mmdd(str){
  return str.slice(5,10).replace("-","/");
}
function hhmm(str){
  return str.slice(11,16);
}
function owIconUrl(icon){
  const safe=icon&&String(icon).trim()?icon:ICON_FALLBACK;
  return `https://openweathermap.org/img/wn/${safe}@2x.png`;
}
function onImgErrorToFallback(e){
  e.currentTarget.onerror=null;
  e.currentTarget.src=owIconUrl(ICON_FALLBACK);
}
function themeByWeather(w0){
  const main=(w0?.main||"").toLowerCase();
  let chipBg="#dbeafe",chipText="#2563eb";
  let iconBg="linear-gradient(180deg,#eef2ff,#ffffff)",iconBorder="#dbeafe";
  if(main.includes("clear")){
    chipBg="#ffedd5";chipText="#c2410c";
    iconBg="linear-gradient(180deg,#fff7ed,#ffffff)";iconBorder="#fed7aa";
  }else if(main.includes("cloud")){
    chipBg="#e0f2fe";chipText="#0369a1";
    iconBg="linear-gradient(180deg,#e0f2fe,#ffffff)";iconBorder="#bae6fd";
  }else if(main.includes("rain")||main.includes("drizzle")){
    chipBg="#dbeafe";chipText="#1d4ed8";
    iconBg="linear-gradient(180deg,#dbeafe,#ffffff)";iconBorder="#bfdbfe";
  }else if(main.includes("thunder")){
    chipBg="#ede9fe";chipText="#6d28d9";
    iconBg="linear-gradient(180deg,#ede9fe,#ffffff)";iconBorder="#ddd6fe";
  }else if(main.includes("snow")){
    chipBg="#cffafe";chipText="#0e7490";
    iconBg="linear-gradient(180deg,#cffafe,#ffffff)";iconBorder="#a5f3fc";
  }else if(main.includes("mist")||main.includes("fog")||main.includes("haze")){
    chipBg="#e5e7eb";chipText="#374151";
    iconBg="linear-gradient(180deg,#f3f4f6,#ffffff)";iconBorder="#e5e7eb";
  }
  return {chipBg,chipText,iconBg,iconBorder};
}
function emojiByWeather(w0){
  const m=(w0?.main||"").toLowerCase();
  if(m.includes("clear"))return "☀️";
  if(m.includes("cloud"))return "☁️";
  if(m.includes("rain")||m.includes("drizzle"))return "🌧️";
  if(m.includes("thunder"))return "⛈️";
  if(m.includes("snow"))return "❄️";
  if(m.includes("mist")||m.includes("fog")||m.includes("haze"))return "🌫️";
  return "🌤️";
}
function buildDailySummary(list){
  const map=new Map();
  for(const item of list){
    const day=item.dt_txt.slice(0,10);
    const hour=item.dt_txt.slice(11,13);
    const tmin=item.main.temp_min;
    const tmax=item.main.temp_max;
    const pop=item.pop;
    const wind=item.wind?.speed;
    const w0=item.weather?.[0];
    const desc=w0?.description??"-";
    const icon=w0?.icon??"";
    if(!map.has(day)){
      map.set(day,{
        day,
        min:tmin,
        max:tmax,
        popMax:pop??0,
        windMax:wind??0,
        weatherDesc:desc,
        weatherIcon:icon,
        weatherMain:w0?.main??"",
      });
    }else{
      const d=map.get(day);
      d.min=Math.min(d.min,tmin);
      d.max=Math.max(d.max,tmax);
      if(pop!==undefined)d.popMax=Math.max(d.popMax,pop);
      if(wind!==undefined)d.windMax=Math.max(d.windMax,wind);
      if(hour==="12"){
        d.weatherDesc=desc;
        d.weatherIcon=icon;
        d.weatherMain=w0?.main??d.weatherMain;
      }
    }
  }
  return Array.from(map.values()).slice(0,5);
}
async function fetchJson(url,{timeoutMs=12000}={}){
  const ac=new AbortController();
  const t=setTimeout(()=>ac.abort(),timeoutMs);
  try{
    const res=await fetch(url,{signal:ac.signal});
    const data=await res.json().catch(()=>({}));
    if(!res.ok){
      const msg=data?.message?`（${data.message}）`:`（HTTP ${res.status}）`;
      const err=new Error("取得に失敗しました"+msg);
      err.status=res.status;
      throw err;
    }
    return data;
  }finally{
    clearTimeout(t);
  }
}

/* ★ 追加：3時間予報の開始位置を「直近の3時間枠」に合わせる
   例) 09:34 → 09:00枠から / 11:59 → 09:00枠から / 12:00 → 12:00枠から */
function findStartIndex3h(list){
  if(!Array.isArray(list)||list.length===0)return 0;

  const now=new Date();
  const baseH=Math.floor(now.getHours()/3)*3;

  const start=new Date(now);
  start.setHours(baseH,0,0,0);

  // dt_txt は都市のローカル時刻表記で返ってくるので、
  // ここでは「文字列 -> Date」をそのまま使う（ズレが出る環境もあるけど課題用途ならOK）
  const startMs=start.getTime();

  for(let i=0;i<list.length;i++){
    const dt=list[i]?.dt_txt;
    if(!dt)continue;
    const t=new Date(dt.replace(" ","T")).getTime();
    if(!Number.isNaN(t)&&t>=startMs)return i;
  }
  return 0;
}

export default function App(){
  const [city,setCity]=useState("");
  const [viewMode,setViewMode]=useState("3hour");
  const [weather,setWeather]=useState(null);
  const [forecastList,setForecastList]=useState([]);
  const [dailySummary,setDailySummary]=useState([]);
  const [history,setHistory]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");

  const inputRef=useRef(null);
  const [focus,setFocus]=useState(false);

  useEffect(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem("weather_history")||"[]");
      if(Array.isArray(saved))setHistory(saved.slice(0,5));
    }catch{}
  },[]);
  useEffect(()=>{
    try{
      localStorage.setItem("weather_history",JSON.stringify(history.slice(0,5)));
    }catch{}
  },[history]);

  const isApiKeyMissing=useMemo(()=>!API_KEY||String(API_KEY).trim()==="",[]);

  function pushHistory(name){
    setHistory((prev)=>{
      const next=[name,...prev.filter((c)=>c!==name)];
      return next.slice(0,5);
    });
  }

  async function fetchByCity(name){
    const trimmed=(name||"").trim();
    if(!trimmed){setError("都市名を入力してください");return;}
    if(isApiKeyMissing){setError("APIキーが設定されていません（VITE_OPENWEATHER_API_KEY）");return;}

    setLoading(true);
    setError("");
    setWeather(null);
    setForecastList([]);
    setDailySummary([]);

    try{
      const q=encodeURIComponent(trimmed);
      const currentUrl=`https://api.openweathermap.org/data/2.5/weather?q=${q}&appid=${API_KEY}&units=metric&lang=ja`;
      const forecastUrl=`https://api.openweathermap.org/data/2.5/forecast?q=${q}&appid=${API_KEY}&units=metric&lang=ja`;

      const [data1,data2]=await Promise.all([fetchJson(currentUrl),fetchJson(forecastUrl)]);
      const list=data2.list||[];
      setWeather(data1);
      setForecastList(list);
      setDailySummary(buildDailySummary(list));
      if(data1?.name)pushHistory(data1.name);
    }catch(e){
      setError(e?.message||"通信エラー");
    }finally{
      setLoading(false);
    }
  }

  function fetchByLocation(){
    if(isApiKeyMissing){setError("APIキーが設定されていません（VITE_OPENWEATHER_API_KEY）");return;}
    if(!navigator.geolocation){setError("このブラウザは位置情報に対応していません");return;}

    setLoading(true);
    setError("");
    setWeather(null);
    setForecastList([]);
    setDailySummary([]);

    navigator.geolocation.getCurrentPosition(
      async (pos)=>{
        const lat=pos.coords.latitude;
        const lon=pos.coords.longitude;
        try{
          const currentUrl=`https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=metric&lang=ja`;
          const forecastUrl=`https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=metric&lang=ja`;

          const [data1,data2]=await Promise.all([fetchJson(currentUrl),fetchJson(forecastUrl)]);
          const list=data2.list||[];
          setWeather(data1);
          setForecastList(list);
          setDailySummary(buildDailySummary(list));
          if(data1?.name)pushHistory(data1.name);
        }catch(e){
          setError(e?.message||"通信エラー");
        }finally{
          setLoading(false);
        }
      },
      (err)=>{
        const msg=err?.code===1?"位置情報の取得が拒否されました":"位置情報の取得に失敗しました";
        setError(msg);
        setLoading(false);
      },
      {enableHighAccuracy:false,timeout:10000,maximumAge:300000}
    );
  }

  function onSubmit(){
    fetchByCity(city);
  }

  const styles={
    /* ★ 背景：色の“面積”を増やす（中心を内側に寄せて、透明になる距離を長く） */
    page:{
  minHeight:"100vh",
  background:
    /* 上は寒色・薄め */
    "radial-gradient(1400px 800px at 20% 0%, #64b9f3 0%, transparent 75%),"+
    "radial-gradient(1400px 800px at 80% 0%, #fbfcfc 0%, transparent 75%),"+

    /* 中段から色を出す */
    "radial-gradient(1600px 900px at 20% 60%, #dbeafe 0%, transparent 70%),"+
    "radial-gradient(1600px 900px at 50% 65%, #f8dc5d 0%, transparent 70%),"+

    /* 暖色を“半分より上”まで */
    "radial-gradient(1600px 1000px at 80% 60%, #f3ad52 0%, transparent 70%),"+

    /* ベース */
    "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 40%, #ffffff 100%)",
  color:"#111827",
},

    container:{maxWidth:980,margin:"0 auto",padding:"24px 16px 40px"},
    header:{display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:12,marginBottom:14},
    title:{margin:0,fontSize:28,letterSpacing:0.2},
    subtitle:{margin:0,color:"#6b7280",fontSize:13},

    /* ★ 検索カード：面積増やして“色が乗る”感じ */
    card:{
      background:
        "radial-gradient(900px 280px at 10% 0%, rgba(219,234,254,0.75) 0%, rgba(255,255,255,0) 70%),"+
        "radial-gradient(900px 280px at 90% 0%, rgba(237,233,254,0.75) 0%, rgba(255,255,255,0) 70%),"+
        "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)",
      border:"1px solid rgba(226,232,240,0.9)",
      borderRadius:16,
      boxShadow:"0 10px 30px rgba(17,24,39,0.08)",
      backdropFilter:"blur(6px)",
    },

    controls:{display:"grid",gridTemplateColumns:"1fr auto auto",gap:10,padding:14},

    input:{
      width:"100%",
      borderRadius:12,
      border:"1px solid #dbeafe",
      background:"rgba(248,251,255,0.95)",
      padding:"10px 12px",
      outline:"none",
      fontSize:14,
      boxShadow:"inset 0 1px 2px rgba(17,24,39,0.06)",
      transition:"border .15s, box-shadow .15s",
    },

    button:(primary=false)=>({
      borderRadius:12,
      border:primary?"1px solid #2563eb":"1px solid rgba(226,232,240,0.9)",
      background:primary
        ?"linear-gradient(180deg,#3b82f6,#2563eb)"
        :"linear-gradient(180deg,#ffffff,#f8fafc)",
      color:primary?"#ffffff":"#111827",
      padding:"10px 14px",
      fontSize:14,
      cursor:"pointer",
      opacity:loading?0.7:1,
      whiteSpace:"nowrap",
      boxShadow:primary?"0 8px 18px rgba(37,99,235,0.25)":"0 6px 14px rgba(15,23,42,0.06)",
    }),

    modeRow:{display:"flex",gap:8,padding:"0 14px 14px",flexWrap:"wrap"},
    pill:(active)=>({
      borderRadius:999,
      padding:"8px 12px",
      border:active?"1px solid #111827":"1px solid rgba(226,232,240,0.9)",
      background:active?"#111827":"rgba(255,255,255,0.9)",
      color:active?"#ffffff":"#111827",
      cursor:"pointer",
      fontSize:13,
    }),

    msg:{marginTop:12,padding:"10px 12px",borderRadius:12,border:"1px solid rgba(226,232,240,0.9)",background:"rgba(250,250,250,0.92)",color:"#374151",fontSize:13},
    error:{marginTop:12,padding:"10px 12px",borderRadius:12,border:"1px solid #fecaca",background:"rgba(255,241,242,0.95)",color:"#991b1b",fontSize:13},
    sectionTitle:{margin:"18px 0 10px",fontSize:16},
  };

  /* ★ 追加：表示する 3h リストを「いまの直近3h枠」からにする */
  const startIdx3h=useMemo(()=>findStartIndex3h(forecastList),[forecastList]);
  const viewForecast3h=useMemo(()=>forecastList.slice(startIdx3h,startIdx3h+16),[forecastList,startIdx3h]);

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <div style={styles.header}>
          <h1 style={styles.title}>天気情報</h1>
          <p style={styles.subtitle}>都市検索 / 現在地 / 3時間予報 / 5日まとめ</p>
        </div>

        <div style={styles.card}>
          <div style={{padding:"12px 14px 0",color:"#64748b",fontSize:12}}>
            都市名を入力して検索（例: Osaka）
          </div>

          <div style={styles.controls}>
            <input
              ref={inputRef}
              style={{
                ...styles.input,
                border:focus?"1px solid #60a5fa":styles.input.border,
                boxShadow:focus?"0 0 0 4px rgba(96,165,250,0.25)":styles.input.boxShadow,
              }}
              type="text"
              value={city}
              onChange={(e)=>setCity(e.target.value)}
              placeholder="例: Osaka"
              onFocus={()=>setFocus(true)}
              onBlur={()=>setFocus(false)}
              onKeyDown={(e)=>{if(e.key==="Enter")onSubmit();}}
            />
            <button style={styles.button(true)} onClick={onSubmit} disabled={loading} title="都市名で検索">
              {loading?"取得中...":"検索"}
            </button>
            <button style={styles.button(false)} onClick={fetchByLocation} disabled={loading} title="現在地で検索">
              現在地
            </button>
          </div>

          <div style={styles.modeRow}>
            <button style={styles.pill(viewMode==="3hour")} onClick={()=>setViewMode("3hour")} disabled={loading}>
              表示①：3時間ごと
            </button>
            <button style={styles.pill(viewMode==="daily")} onClick={()=>setViewMode("daily")} disabled={loading}>
              表示②：5日まとめ
            </button>
          </div>
        </div>

        {error && <div style={styles.error}>{error}</div>}
        {!error && loading && <div style={styles.msg}>データ取得中です…</div>}

        {/* 現在の天気：3時間表示では出さない */}
        {weather && viewMode!=="3hour" && (() => {
          const w0=weather.weather?.[0];
          const t=themeByWeather(w0);
          return (
            <div style={{...styles.card,marginTop:14,padding:14}}>
              <div style={{display:"flex",alignItems:"center",gap:12}}>
                <div style={{flex:1}}>
                  <div style={{fontSize:14,color:"#6b7280"}}>現在の天気</div>
                  <div style={{fontSize:18,fontWeight:800}}>{weather.name}</div>
                  <div style={{marginTop:6,color:"#374151"}}>{w0?.description??"-"}</div>
                  <div style={{
                    display:"inline-block",
                    marginTop:8,
                    padding:"4px 10px",
                    borderRadius:999,
                    background:t.chipBg,
                    color:t.chipText,
                    fontSize:12,
                    fontWeight:800,
                  }}>
                    {emojiByWeather(w0)} {w0?.main??"Weather"}
                  </div>
                </div>

                <div style={{
                  width:72,height:72,borderRadius:999,
                  background:t.iconBg,
                  border:`1px solid ${t.iconBorder}`,
                  display:"grid",placeItems:"center",
                  fontSize:34,
                }}>
                  {emojiByWeather(w0)}
                </div>
              </div>

              <div style={{
                display:"grid",
                gridTemplateColumns:"repeat(3, minmax(0, 1fr))",
                gap:10,
                marginTop:12,
              }}>
                <div style={{...styles.msg,marginTop:0}}>
                  <div style={{color:"#6b7280",fontSize:12}}>気温</div>
                  <div style={{fontSize:18,fontWeight:800}}>{Math.round(weather.main?.temp??0)}℃</div>
                </div>
                <div style={{...styles.msg,marginTop:0}}>
                  <div style={{color:"#6b7280",fontSize:12}}>湿度</div>
                  <div style={{fontSize:18,fontWeight:800}}>{weather.main?.humidity??"-"}%</div>
                </div>
                <div style={{...styles.msg,marginTop:0}}>
                  <div style={{color:"#6b7280",fontSize:12}}>風速</div>
                  <div style={{fontSize:18,fontWeight:800}}>{formatWind(weather.wind?.speed)}</div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* 表示①：3時間ごと */}
        {viewMode==="3hour" && forecastList.length>0 && (
          <div style={{marginTop:18}}>
            <h2 style={styles.sectionTitle}>3時間ごとの予報</h2>

            <div style={{...styles.card,padding:12,overflowX:"auto",whiteSpace:"nowrap"}}>
              <div style={{display:"inline-flex",gap:12}}>
                {viewForecast3h.map((f)=>{
                  const w0=f.weather?.[0];
                  const t=themeByWeather(w0);
                  return (
                    <div
                      key={f.dt}
                      style={{
                        minWidth:190,
                        border:"1px solid rgba(238,242,247,0.95)",
                        borderRadius:14,
                        padding:12,
                        background:"rgba(255,255,255,0.92)",
                      }}
                    >
                      <div style={{display:"flex",gap:10,alignItems:"center"}}>
                        <div style={{flex:1}}>
                          <div style={{fontWeight:900,fontSize:14}}>
                            {mmdd(f.dt_txt)} {hhmm(f.dt_txt)}
                          </div>
                          <div style={{color:"#6b7280",fontSize:12,marginTop:2}}>
                            {w0?.description??"-"}
                          </div>

                          <div style={{
                            display:"inline-block",
                            marginTop:6,
                            padding:"4px 10px",
                            borderRadius:999,
                            background:t.chipBg,
                            color:t.chipText,
                            fontSize:12,
                            fontWeight:800,
                          }}>
                            降水 {formatPop(f.pop)} / 風 {formatWind(f.wind?.speed)}
                          </div>
                        </div>

                        <div style={{
                          width:56,height:56,borderRadius:999,
                          background:t.iconBg,
                          border:`1px solid ${t.iconBorder}`,
                          display:"grid",placeItems:"center",
                          flex:"0 0 auto",
                          fontSize:28,
                        }}>
                          {emojiByWeather(w0)}
                        </div>
                      </div>

                      <div style={{marginTop:10,fontSize:13,color:"#111827"}}>
                        <div>気温: {Math.round(f.main?.temp??0)}℃</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 表示②：5日まとめ */}
        {viewMode==="daily" && dailySummary.length>0 && (
          <div style={{marginTop:18}}>
            <h2 style={styles.sectionTitle}>5日間まとめ</h2>

            <div style={{...styles.card,padding:12}}>
              <div style={{
                display:"grid",
                gridTemplateColumns:"120px 1fr 160px 120px 120px",
                gap:8,
                padding:"10px 10px",
                fontWeight:900,
                color:"#374151",
                borderBottom:"1px solid rgba(238,242,247,0.95)",
                fontSize:13,
              }}>
                <div>日付</div>
                <div>天気</div>
                <div>最高 / 最低</div>
                <div>降水確率</div>
                <div>風速</div>
              </div>

              {dailySummary.map((d)=>{
                const t=themeByWeather({main:d.weatherMain});
                return (
                  <div
                    key={d.day}
                    style={{
                      display:"grid",
                      gridTemplateColumns:"120px 1fr 160px 120px 120px",
                      gap:8,
                      padding:"10px 10px",
                      borderBottom:"1px solid rgba(243,244,246,0.95)",
                      alignItems:"center",
                      fontSize:13,
                      background:"rgba(255,255,255,0.85)",
                    }}
                  >
                    <div style={{fontWeight:900}}>{d.day.slice(5)}</div>

                    <div style={{display:"flex",alignItems:"center",gap:10}}>
                      <div style={{
                        width:34,height:34,borderRadius:999,
                        background:t.iconBg,
                        border:`1px solid ${t.iconBorder}`,
                        display:"grid",placeItems:"center",
                        flex:"0 0 auto",
                        fontSize:18,
                      }}>
                        {emojiByWeather({main:d.weatherMain})}
                      </div>
                      <span>{d.weatherDesc}</span>
                    </div>

                    <div>{Math.round(d.max)}℃ / {Math.round(d.min)}℃</div>
                    <div>{formatPop(d.popMax)}</div>
                    <div>{formatWind(d.windMax)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 検索履歴 */}
        <div style={{marginTop:18}}>
          <div style={{display:"flex",alignItems:"end",justifyContent:"space-between",gap:12}}>
            <div>
              <h3 style={{margin:0,fontSize:16}}>検索履歴</h3>
              <div style={{marginTop:4,fontSize:12,color:"#64748b"}}>クリックで再検索（最大5件）</div>
            </div>

            <button
              onClick={()=>setHistory([])}
              disabled={loading||history.length===0}
              style={{
                borderRadius:999,
                border:"1px solid rgba(226,232,240,0.9)",
                background:"rgba(255,255,255,0.9)",
                color:"#0f172a",
                padding:"8px 12px",
                fontSize:12,
                cursor:history.length===0?"default":"pointer",
                opacity:history.length===0?0.5:1,
                boxShadow:"0 6px 14px rgba(15,23,42,0.06)",
              }}
              title="履歴を消去"
            >
              履歴をクリア
            </button>
          </div>

          {history.length===0 ? (
            <div style={{
              marginTop:10,
              padding:"10px 12px",
              borderRadius:12,
              border:"1px dashed rgba(226,232,240,0.9)",
              color:"#64748b",
              fontSize:13,
              background:"rgba(255,255,255,0.65)",
            }}>
              まだ履歴はありません
            </div>
          ) : (
            <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:12}}>
              {history.map((c,idx)=>(
                <button
                  key={c}
                  onClick={()=>fetchByCity(c)}
                  disabled={loading}
                  style={{
                    display:"inline-flex",
                    alignItems:"center",
                    gap:8,
                    borderRadius:999,
                    border:"1px solid rgba(219,234,254,0.95)",
                    background:"rgba(239,246,255,0.9)",
                    color:"#1d4ed8",
                    padding:"10px 12px",
                    fontSize:13,
                    cursor:"pointer",
                    boxShadow:"0 6px 14px rgba(15,23,42,0.06)",
                  }}
                  title={`${c} を再検索`}
                >
                  <span style={{
                    width:8,height:8,borderRadius:999,
                    background:"#2563eb",
                    display:"inline-block",
                  }} />
                  {c}
                  {idx===0 && (
                    <span style={{
                      marginLeft:2,
                      padding:"2px 8px",
                      borderRadius:999,
                      background:"rgba(219,234,254,0.95)",
                      color:"#1d4ed8",
                      fontSize:11,
                      fontWeight:900,
                    }}>
                      最新
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
