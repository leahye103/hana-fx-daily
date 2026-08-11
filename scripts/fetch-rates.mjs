// 하나은행 최초(1회차) 고시 환율에서 USD/EUR 송금 보낼때/받을때를 뽑아 docs/data.json 으로 저장한다.
// 의존성 없음 (Node 18+ 내장 fetch 사용)

import { writeFileSync, mkdirSync } from "node:fs";

const ENDPOINT = "https://www.kebhana.com/cms/rate/wpfxd651_01i_01.do";
const pad2 = (n) => String(n).padStart(2, "0");

// 서버가 어느 시간대든 한국 날짜 기준으로 조회하도록 KST(UTC+9)로 환산
function kstNow() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000);
}

function kstParts(d, dayOffset = 0) {
  const t = new Date(d.getTime() + dayOffset * 86400000);
  return {
    y: t.getUTCFullYear(),
    m: pad2(t.getUTCMonth() + 1),
    d: pad2(t.getUTCDate())
  };
}

async function fetchHtml({ y, m, d }) {
  const body = new URLSearchParams({
    ajax: "true",
    curCd: "",
    tmpInqStrDt: `${y}-${m}-${d}`,
    pbldDvCd: "1", // 고시회차: 최초
    pbldSqn: "",
    inqStrDt: `${y}${m}${d}`,
    inqKindCd: "1",
    requestTarget: "searchContentDiv"
  });
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      Referer:
        "https://www.kebhana.com/cont/mall/mall15/mall1501/index.jsp?_menuNo=23100"
    },
    body: body.toString()
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// 통화 행의 숫자 순서: [0]현찰사실때 [1]spread [2]현찰파실때 [3]spread [4]송금보낼때 [5]송금받을때 ...
function parseCurrency(html, cur) {
  const anchor = html.indexOf(`goFluctuation('${cur}'`);
  if (anchor < 0) return null;
  const next = html.indexOf("goFluctuation(", anchor + 20);
  const seg = html.slice(anchor, next > 0 ? next : anchor + 2000);
  const nums = seg.replace(/<[^>]*>/g, " ").match(/\d{1,3}(?:,\d{3})*\.\d+/g);
  if (!nums || nums.length < 6) return null;
  return { send: nums[4], receive: nums[5] };
}

function parseMeta(html) {
  const baseDate = (html.match(/기준일<\/em>\s*:\s*<strong>([^<]+)</) || [])[1] || "";
  const round = (html.match(/\((\d+)회차\)/) || [])[1] || "";
  const t = html.match(/(\d{2})시(\d{2})분(\d{2})초/);
  return {
    baseDate: baseDate.trim(),
    round,
    announcedAt: t ? `${t[1]}:${t[2]}:${t[3]}` : ""
  };
}

// 오늘부터 최대 7일 거슬러 올라가며 고시가 있는 날을 찾는다 (주말/공휴일 대비)
async function run() {
  const now = kstNow();
  for (let i = 0; i < 7; i++) {
    const p = kstParts(now, -i);
    let html;
    try {
      html = await fetchHtml(p);
    } catch (e) {
      console.error(`${p.y}${p.m}${p.d} 조회 오류: ${e.message}`);
      continue;
    }
    const usd = parseCurrency(html, "USD");
    const eur = parseCurrency(html, "EUR");
    if (usd && eur) {
      const meta = parseMeta(html);
      const data = {
        dateLabel: `${p.m}/${p.d}`,
        baseDate: `${p.y}-${p.m}-${p.d}`,
        usd,
        eur,
        meta,
        updatedAt: new Date().toISOString()
      };
      mkdirSync("docs", { recursive: true });
      writeFileSync("docs/data.json", JSON.stringify(data, null, 2) + "\n", "utf8");
      console.log(
        `[${data.dateLabel}] USD ${usd.send} / ${usd.receive} · EUR ${eur.send} / ${eur.receive} (${meta.round}회차 ${meta.announcedAt})`
      );
      return;
    }
    console.error(`${p.y}${p.m}${p.d}: 고시 데이터 없음, 이전 영업일 확인`);
  }
  throw new Error("최근 7일 내 고시 환율을 찾지 못했습니다.");
}

run().catch((e) => {
  console.error("실패:", e.message);
  process.exit(1);
});
