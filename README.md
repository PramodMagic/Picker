# Pick List Picker

Warehouse pick list tool: admin Excel upload karta hai, picker bin + product scan karke pick karta hai, admin ek Excel report download karta hai.

## Kya-kya hai
- Admin login -> Excel/CSV upload (date + type: India Pick List / DF Pick List + warehouse)
- Picker login -> warehouse -> pick list -> bin scan -> 1-1 SKU + qty -> product scan -> OK
- Galat scan kabhi accept nahi hota (exact match + 2 baar same read + EAN/UPC checksum)
- Scan na ho to manual type (wo bhi exact match hona chahiye)
- SKU copy ho sakta hai, edit nahi
- Bin ka status: Pending / Adhura / Close, koi aur pick kar raha ho to dikhta hai
- Bin poora pick hone par close, poori list pick hone par auto-complete
- Picker: warehouse -> pick list (India / DF) select karta hai; list ke andar Remark select karta hai (jaise Vendor A / Vendor B / No remark / All remarks); phir bins aur pick screen par sirf usi remark ka data dikhta hai. List mein ek hi (ya koi) remark ho to selector nahi dikhta
- Photos: SKU par jitni photos product website par slider mein hain (main + _1_, _2_, _3_ ...), sab app mein swipe karke dikhti hain. Photo par tap karo to full-screen viewer (swipe, arrows, thumbnails). Duplicate photo (same size) apne aap hat jati hai. Admin > Settings > Test a photo se check kar sakte ho kitni photos mili
- Admin: users, warehouses, types, image links, ek Excel report

## Deploy (GitHub + Upstash + Vercel)
Poore step simple Hinglish mein chat mein diye gaye hain. Short version:
1. Ye folder GitHub par upload karo
2. Upstash par free Redis banao -> REST URL aur REST TOKEN copy karo
3. Vercel par GitHub repo import karo, ye Environment Variables daalo:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
   - `ADMIN_PASSWORD` (admin ka password)
   - `SESSION_SECRET` (koi bhi lamba random text)
   - `ADMIN_USER` (optional, default `admin`)
4. Deploy dabao

## Local test (optional, computer par Node chahiye)
`node test/dev-server.js` -> http://localhost:3000 (admin / admin123, memory wali nakli database)
