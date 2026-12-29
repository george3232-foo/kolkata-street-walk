"""Create a double-clickable copy from the production site. Assets are unpacked to local blob URLs."""
from pathlib import Path
from base64 import b64encode
from mimetypes import guess_type
import re,json,os,html
P=Path(__file__).resolve().parents[1];D=P/'dist';B=D/'assets';os.chdir(P)
enc=lambda p:b64encode(p.read_bytes()).decode()
page=(D/'index.html').read_text();js=next(B.glob('index-*.js')).read_text();css=next(B.glob('index-*.css')).read_text()
css=re.sub(r'url\(\./([^)]+)\)',lambda m:'url(data:font/'+m[1].split('.')[-1]+';base64,'+enc(B/m[1])+')',css)
page=re.sub(r'<script type="module"[^>]*src="[^"]+"[^>]*></script>','',page);page=re.sub(r'<link rel="stylesheet"[^>]*>',lambda _:'<style>'+css+'</style>',page)
page=page.replace('href="./mark.svg"','href="data:image/svg+xml;base64,'+enc(D/'mark.svg')+'"')
url=r'new URL\("data/"\+([\w$]+),document.baseURI\).href';assert len(re.findall(url,js))==1
js=re.sub(url,lambda x:'streetAsset('+x[1]+')',js)
pre='''const streetBytes={};const streetAsset=(key)=>{const [type,b64]=streetBytes[key];let data;
if(Uint8Array.fromBase64){data=Uint8Array.fromBase64(b64)}else{const str=atob(b64);data=new Uint8Array(str.length);for(let i=0;i<data.length;i++)data[i]=str.charCodeAt(i)}
delete streetBytes[key];return URL.createObjectURL(new Blob([data],{type}))};\n'''
for f in sorted((D/'data').iterdir()):
    if f.is_file():pre+='streetBytes['+json.dumps(f.name)+']=['+json.dumps(guess_type(str(f))[0] or 'application/octet-stream')+',"'+enc(f)+'"];\n'
assert '</script' not in js
credits=(D/'Licenses.txt').read_text().replace('--','—')
page=page.replace('</body>',f'<!--\n{credits}\n--><script type="module">'+pre+js+'</script></body>')
assert 'src="./assets/' not in page and 'href="./assets/' not in page
out=P/'Kolkata_Walk.html';out.write_text(page);print(out.name,out.stat().st_size)