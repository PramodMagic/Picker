const http=require("http");
http.createServer((q,r)=>{
  r.setHeader("content-type","text/html");
  if(q.url.startsWith("/product/x/700")) return r.end('<meta property="og:image" content="/static/logo.png"><script>{"img":"https:\\/\\/cdn.shop.com\\/product_img\\/9\\/700\\/700_1_image.jpg"}</script>');
  if(q.url.startsWith("/product/x/800")) return r.end('<meta property="og:image" content="/static/logo.png">');
  r.statusCode=404;r.end("nf");
}).listen(8801,async()=>{
  const {findPhoto}=require("../lib/image");
  console.log("embedded:",await findPhoto("http://127.0.0.1:8801",["700"]));
  console.log("logo-only (expect null):",await findPhoto("http://127.0.0.1:8801",["800"]));
  process.exit(0);
});
