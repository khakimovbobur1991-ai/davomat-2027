const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright"); const fs=require("fs");
const FONTCSS=`@font-face{font-family:"Onest";src:local("Inter");font-weight:100 900}@font-face{font-family:"Oswald";src:local("Liberation Sans Narrow Bold"),local("LiberationSansNarrow-Bold");font-weight:100 900}`;
async function open(b,u,w,h,dpr){const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:dpr||2,locale:"ru-RU",timezoneId:"Asia/Tashkent",isMobile:w<600,hasTouch:w<600});const p=await ctx.newPage();
p.on("pageerror",e=>console.log("ERR",u,String(e)));p.on("dialog",d=>d.accept());
await p.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(require("path").join(__dirname, "fake-supabase.js"), "utf8") }));
await p.route(/fonts\.googleapis/, r => r.fulfill({contentType:"text/css",body:FONTCSS}));
await p.route(/fonts\.gstatic|telegram\.org/, r => r.abort());
await p.goto("http://localhost:"+(process.env.UI_PORT||8099)+"/");await p.waitForSelector("#lg-u");
if(u){await p.fill("#lg-u",u);await p.fill("#lg-p","test12345");await p.click("#lg-btn");await p.waitForTimeout(3000);}
return p;}
module.exports={chromium,open};
