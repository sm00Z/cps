// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
const path=require("path"),http=require("http"),fs=require("fs");
const SITE=path.resolve(process.argv[2]||".");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
	".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".bin": "application/octet-stream", ".zip": "application/zip",
	".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".pdf": "application/pdf", ".jpg": "image/jpeg", ".webp": "image/webp" };
http.createServer((req,res)=>{let p;try{p=decodeURIComponent(new URL(req.url,"http://x").pathname)}catch{return res.writeHead(400).end()}
if(p==="/sw.js")return void res.writeHead(404).end();
let file=path.normalize(path.join(SITE,p)); if(!file.startsWith(SITE))return void res.writeHead(403).end();
fs.stat(file,(err,st)=>{if(!err&&st.isDirectory())file=path.join(file,"index.html");
fs.readFile(file,(e,data)=>{if(e){console.log("404",p);return void res.writeHead(404,{"Content-Type":MIME[".html"]}).end("")}
res.writeHead(200,{"Content-Type":MIME[path.extname(file).toLowerCase()]||"application/octet-stream","Cache-Control":"no-cache"});res.end(data)})})}).listen(47325,"127.0.0.1");
