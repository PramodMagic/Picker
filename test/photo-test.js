const http=require("http");
http.createServer((q,r)=>{
  if(q.url.startsWith("/products/shirt")){r.setHeader("content-type","text/html");return r.end('<meta property="og:image" content="/img/shirt.jpg">');}
  if(q.url.startsWith("/search/suggest.json")){r.setHeader("content-type","application/json");return r.end(JSON.stringify({resources:{results:{products:[{image:"https://cdn.example/x.jpg"}]}}}));}
  r.statusCode=404;r.end("nf");
}).listen(8801,async()=>{
  const {findPhoto,photoFromLink}=require("../lib/image");
  console.log("link:",await photoFromLink("http://127.0.0.1:8801/products/shirt"));
  console.log("shopify:",await findPhoto("http://127.0.0.1:8801",["ABC"]));
  process.exit(0);
});
