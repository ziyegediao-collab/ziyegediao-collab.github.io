// PMP 刷题模拟 · 答题引擎（新版界面）
// 数据结构与 questions.js 兼容：BANK = [{d, q, options[4], a, why}]
// localStorage 键保持 pmpStats，不丢历史记录。
const GLOSSARY = {
  "Sprint": "一段固定时长（比如两周）的集中开发周期，结束要拿出能用的成果",
  "Sprint目标": "这个周期内团队承诺要达成的核心结果",
  "产品负责人": "负责排需求优先级、替业务拍板“先做什么”的人",
  "产品待办": "按优先级排好的需求清单",
  "站会": "敏捷团队每天简短同步进展、计划和阻碍的会，一般 15 分钟",
  "回顾会": "每个周期结束后，团队复盘流程问题并定改进措施的会",
  "验收标准": "一条需求做到什么样才算完成、能被接受的判断条件",
  "变更控制流程": "所有改动先申请、先评估、先批准再动手的一套规矩",
  "基准": "批准后用来对照的原定范围、进度和成本底线",
  "CPI": "成本绩效指数，花 1 块钱实际干出多少活的比值，低于 1 说明超支",
  "SPI": "进度绩效指数，实际干的活和计划该干的活的比值，低于 1 说明进度落后",
  "风险登记册": "把已识别的风险、影响和应对办法记在一起的清单",
  "收益实现计划": "项目交付后，收益怎么产生、由谁负责跟进的计划",
  "干系人": "项目结果会影响到他、或者他能影响项目的人",
  "干系人参与计划": "针对每个关键干系人，定好沟通方式、频率和参与程度的计划",
  "发起人": "为项目出钱并拍板方向的人",
  "职能经理": "管编制和绩效的直线领导，不是项目经理",
  "仆人式领导": "领导先服务团队、扫清障碍，而不是发号施令",
  "赶工": "加人手、加班来压缩工期，成本会上升",
  "快速跟进": "把原来串行的工作改成并行做，省时间但返工风险变大",
  "ESG": "环境、社会和公司治理三个方面的合规要求",
  "挣值": "用钱来衡量项目干了多少活的方法",
  "用户故事": "从用户角度写的一条小需求",
  "看板": "用列和卡片可视化工作流、限制在制品数量的敏捷方法"
};

const MODES = {
  daily:    { label: "每日五题",   count: 5 },
  baseline: { label: "100 题摸底", count: 100 },
  mock:     { label: "全真模拟",   count: 180 }
};
const SECONDS_PER_Q = 80;

let session = null, timerId = null, showWrongOnly = false;

function shuffle(a){ a=[...a]; for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
function fmt(s){ s=Math.max(0,Math.floor(s)); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), ss=s%60;
  return (h>0 ? h+":" : "") + String(m).padStart(2,"0") + ":" + String(ss).padStart(2,"0"); }
function esc(t){ return String(t).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function $(id){ return document.getElementById(id); }
function loadStats(){ try{ return JSON.parse(localStorage.getItem("pmpStats")||"{}"); }catch(e){ return {}; } }
function saveStats(s){ localStorage.setItem("pmpStats", JSON.stringify(s)); }
function show(id){ ["home","quiz","result"].forEach(x=>$(x).classList.toggle("hidden", x!==id));
  if (typeof window !== "undefined" && window.scrollTo) window.scrollTo({top:0}); }

function renderHome(){
  const s = loadStats();
  $("bankCount").textContent = BANK.length;
  $("bankInfo").textContent = BANK.length >= 180
    ? "当前题库共 " + BANK.length + " 道，全真模拟为完整 180 题 / 4 小时。"
    : "当前题库共 " + BANK.length + " 道（持续扩充中）；题库不足时，全真模拟按现有题量抽题、时长等比缩短。";
  $("statsBody").innerHTML = s.total
    ? '<div class="stats-grid">' +
        '<div class="stat"><b>' + s.total + '</b><span>累计完成（套）</span></div>' +
        '<div class="stat"><b>' + s.answered + '</b><span>累计答题（道）</span></div>' +
        '<div class="stat"><b>' + Math.round(100*s.right/s.answered) + '%</b><span>总正确率</span></div>' +
      '</div>'
    : '<p class="note" style="margin-top:8px">还没有记录，做完一套这里就有统计。</p>';
  $("glossary").innerHTML = Object.entries(GLOSSARY)
    .map(([k,v])=>"<div><b>"+esc(k)+"</b><span>"+esc(v)+"</span></div>").join("");
  show("home");
}


// ECO 2026 权重：人员 33% / 过程 41% / 业务环境 26%。
// 100 题摸底与全真模拟按此比例分层抽题；某领域题量不足时，
// 用敏捷/混合题作补充池填满（按其 d 标签计分），再不够才用剩余题补。
const ECO_WEIGHTS = { "人员": 0.33, "过程": 0.41, "业务环境": 0.26 };
function drawQuestions(mode, count){
  const n = Math.min(count, BANK.length);
  if (mode === "daily") return shuffle(BANK).slice(0, n);
  const targets = {};
  let assigned = 0;
  Object.keys(ECO_WEIGHTS).forEach(d=>{
    targets[d] = Math.round(n * ECO_WEIGHTS[d]); assigned += targets[d];
  });
  targets["业务环境"] += n - assigned; // 舍入差归业务环境，保证总数
  const used = new Set(), picked = [];
  Object.keys(ECO_WEIGHTS).forEach(d=>{
    shuffle(BANK.filter(q=>q.d===d)).slice(0, targets[d]).forEach(q=>{ used.add(q); picked.push(q); });
  });
  if (picked.length < n) {
    shuffle(BANK.filter(q=>(q.d==="敏捷"||q.d==="混合") && !used.has(q)))
      .slice(0, n - picked.length).forEach(q=>{ used.add(q); picked.push(q); });
  }
  if (picked.length < n) {
    shuffle(BANK.filter(q=>!used.has(q))).slice(0, n - picked.length)
      .forEach(q=>{ used.add(q); picked.push(q); });
  }
  return shuffle(picked);
}
function ecoNoteText(qs){
  const c = {};
  qs.forEach(q=>{ c[q.d] = (c[q.d]||0) + 1; });
  const parts = ["人员","过程","敏捷","业务环境","混合"].filter(d=>c[d])
    .map(d=>d+" "+c[d]+" 道").join(" · ");
  return "本套抽题构成：" + parts + "。对照 ECO 2026 权重（人员 33% / 过程 41% / 业务环境 26%）：" +
    "已按比例优先从三大领域抽取，领域题量不足部分由敏捷/混合题补充；" +
    "真考中敏捷题分布于三大领域内，本模拟分数作耐力与方向参考，不等同真考权重分。";
}

function startQuiz(mode){
  const conf = MODES[mode] || MODES.daily;
  const qs = drawQuestions(mode, conf.count);
  session = { mode, label: conf.label, qs,
              ans: Array(qs.length).fill(-1), flag: Array(qs.length).fill(false),
              idx: 0, left: qs.length * SECONDS_PER_Q, total: qs.length,
              startedAt: Date.now() };
  showWrongOnly = false;
  $("gridBox").open = qs.length <= 20;
  clearInterval(timerId);
  timerId = setInterval(()=>{
    session.left--;
    paintTimer();
    if(session.left<=0){ clearInterval(timerId); submitQuiz(true); }
  }, 1000);
  show("quiz");
  renderQ();
}
function paintTimer(){
  $("timerVal").textContent = fmt(session.left);
  $("timer").classList.toggle("low", session.left < 300);
}
function renderQ(){
  const q = session.qs[session.idx];
  const done = session.ans.filter(a=>a>=0).length;
  const flagged = session.flag.filter(Boolean).length;
  $("qPos").innerHTML = "第 " + (session.idx+1) + " <small>/ " + session.total + " 题</small>";
  $("qDom").textContent = q.d;
  $("qMode").textContent = session.label;
  paintTimer();
  $("prog").style.width = (100*done/session.total) + "%";
  $("nDone").textContent = done;
  $("nTodo").textContent = session.total - done;
  $("nFlag").textContent = flagged;
  $("qStem").textContent = q.q;
  $("opts").innerHTML = q.options.map((o,i)=>
    '<button class="opt'+(session.ans[session.idx]===i?" sel":"")+'" onclick="pick('+i+')" aria-pressed="'+(session.ans[session.idx]===i)+'">'+
    '<span class="badge">'+"ABCD"[i]+'</span><span class="txt">'+esc(o)+'</span></button>').join("");
  $("prevBtn").disabled = session.idx===0;
  $("nextBtn").textContent = session.idx===session.total-1 ? "已是最后一题" : "下一题 →";
  $("nextBtn").disabled = session.idx===session.total-1;
  const fb = $("flagBtn");
  fb.textContent = session.flag[session.idx] ? "已标记存疑 · 点按取消" : "标记存疑";
  fb.classList.toggle("warn-on", session.flag[session.idx]);
  $("grid").innerHTML = session.qs.map((_,i)=>
    '<button class="'+(session.ans[i]>=0?"done ":"")+(session.flag[i]?"flag ":"")+(i===session.idx?"cur":"")+
    '" onclick="jump('+i+')" aria-label="第 '+(i+1)+' 题">'+(i+1)+"</button>").join("");
}
function pick(i){ session.ans[session.idx]=i; renderQ(); }
function jump(i){ session.idx=i; renderQ(); }
function move(d){ session.idx=Math.min(session.total-1, Math.max(0, session.idx+d)); renderQ(); }
function toggleFlag(){ session.flag[session.idx]=!session.flag[session.idx]; renderQ(); }
function quitQuiz(){
  if(!confirm("放弃本套？本套进度不会保存，也不会计入记录。")) return;
  clearInterval(timerId); session = null; renderHome();
}

function submitQuiz(timeout){
  if(!session) return;
  if(!timeout && session.ans.includes(-1)){
    const n = session.ans.filter(a=>a<0).length;
    const f = session.flag.filter(Boolean).length;
    if(!confirm("还有 " + n + " 道题没做" + (f ? "、" + f + " 道标记存疑" : "") + "，确定交卷吗？")) return;
  }
  clearInterval(timerId);
  const qs = session.qs, ans = session.ans;
  let right = 0; const doms = {};
  qs.forEach((q,i)=>{
    const ok = ans[i]===q.a; if(ok) right++;
    doms[q.d] = doms[q.d] || {r:0, t:0};
    doms[q.d].t++; if(ok) doms[q.d].r++;
  });
  const pct = Math.round(100*right/qs.length);
  const usedMin = Math.max(1, Math.round((Date.now()-session.startedAt)/60000));
  $("scorePct").textContent = pct + "%";
  const ring = $("scoreRing");
  ring.style.setProperty("--p", pct);
  ring.style.setProperty("--ring-c", pct>=70 ? "#3fd68f" : pct>=50 ? "#ffb84d" : "#ff6b7a");
  $("scoreTitle").textContent = session.label + " · " + right + " / " + qs.length;
  $("scoreSub").textContent = (timeout ? "时间到，自动交卷。" : "交卷完成。") +
    "用时约 " + usedMin + " 分钟" +
    (pct>=70 ? "，达到 70% 安全线，稳住这个节奏。" :
     pct>=50 ? "，离 70% 安全线还差一截，错题逐道看解析。" :
               "，先别灰心 —— 把错题解析看完，比再刷一套更值。");
  const order = ["人员","过程","敏捷","业务环境","混合"];
  const entries = Object.entries(doms).sort((a,b)=>{
    const ia=order.indexOf(a[0]), ib=order.indexOf(b[0]);
    return (ia<0?99:ia)-(ib<0?99:ib);
  });
  $("domBreak").innerHTML = entries.map(([d,v])=>{
    const p = Math.round(100*v.r/v.t);
    return '<div class="dom-row"><span class="dn">'+esc(d)+'</span>'+
      '<span class="dom-bar"><i style="width:'+p+'%"></i></span>'+
      '<span class="dv"><b>'+p+'%</b> · '+v.r+'/'+v.t+'</span></div>';
  }).join("");
  const ecoEl = $("ecoNote"); if (ecoEl) ecoEl.textContent = session.mode === "daily" ? "" : ecoNoteText(qs);
  $("wrongBtn").textContent = "只看错题";
  renderResList();
  const s = loadStats();
  s.total=(s.total||0)+1; s.answered=(s.answered||0)+qs.length; s.right=(s.right||0)+right;
  saveStats(s);
  show("result");
}
function renderResList(){
  const qs = session.qs, ans = session.ans;
  const html = qs.map((q,i)=>{
    const ok = ans[i]===q.a, skipped = ans[i]<0;
    if(showWrongOnly && ok) return "";
    const verdict = ok ? '<span class="verdict ok">答对</span>'
                  : skipped ? '<span class="verdict skip">未作答</span>'
                  : '<span class="verdict no">答错</span>';
    return '<div class="res-q"><div class="res-head"><span class="rn">第 '+(i+1)+' 题</span>'+
      '<span class="tag">'+esc(q.d)+'</span>'+verdict+
      (session.flag[i] ? '<span class="tag" style="color:var(--warn);border-color:rgba(255,184,77,.5)">曾标记存疑</span>' : '')+
      '</div><p class="rq">'+esc(q.q)+'</p>'+
      q.options.map((o,j)=>{
        const cls = j===q.a ? " right" : (j===ans[i] ? " mine" : "");
        const mark = j===q.a ? '<span class="mark">正确答案</span>'
                   : (j===ans[i] ? '<span class="mark">你的选择</span>' : '');
        return '<div class="res-opt'+cls+'"><span class="badge">'+"ABCD"[j]+'</span>'+
               '<span>'+esc(o)+'</span>'+mark+'</div>';
      }).join("")+
      '<p class="why"><b>解析</b>　'+esc(q.why)+'</p></div>';
  }).join("");
  $("resList").innerHTML = html || '<p class="empty">全部答对，没有错题。这一套拿捏了。</p>';
}
function filterWrong(btn){
  showWrongOnly = !showWrongOnly;
  btn.textContent = showWrongOnly ? "查看全部" : "只看错题";
  renderResList();
}
function backHome(){ clearInterval(timerId); renderHome(); }
function clearStats(){
  if(!confirm("清除本机浏览器里的全部刷题记录？")) return;
  localStorage.removeItem("pmpStats"); renderHome();
}

// 键盘：A–D / 1–4 选题，←/→ 翻题，F 标记存疑
if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("keydown", e=>{
    if(!session || $("quiz").classList.contains("hidden")) return;
    const k = e.key.toLowerCase();
    if("abcd".includes(k)) pick("abcd".indexOf(k));
    else if("1234".includes(k)) pick(Number(k)-1);
    else if(e.key==="ArrowRight") move(1);
    else if(e.key==="ArrowLeft") move(-1);
    else if(k==="f") toggleFlag();
  });
}

renderHome();
