const http=require("http");
http.createServer((q,r)=>{
  if(q.method==="HEAD" && /\/product_img\/276\/70095419\/image\.jpg$/.test(q.url)){r.setHeader("content-type","image/jpeg");return r.end();}
  if(q.method==="HEAD" && /\/product_img\/255\/70011005\/70011005_1_image\.jpg$/.test(q.url)){r.setHeader("content-type","image/jpeg");return r.end();}
  r.statusCode=404;r.end();
}).listen(8802,async()=>{
  const {probePatterns}=require("../lib/image");
  const P=["http://127.0.0.1:8802/product_img/{n}/{sku}/image.jpg","http://127.0.0.1:8802/product_img/{n}/{sku}/{sku}_1_image.jpg"];
  let t=Date.now();
  console.log(await probePatterns(P,"70095419",[200,350],[]), Date.now()-t,"ms");
  console.log(await probePatterns(P,"70011005",[200,350],[276]));
  console.log("missing:",await probePatterns(P,"999",[200,350],[]));
  process.exit(0);
});
