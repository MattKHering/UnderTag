import base64
import hmac
import json
import os
import re
import secrets
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import scanner as s

PASSWORD = os.getenv("UNDERTAG_PASSWORD") or secrets.token_urlsafe(16)
AUTH = "Basic " + base64.b64encode(("matt:"+PASSWORD).encode()).decode()
PORT = int(os.getenv("PORT","8787"))


class Handler(BaseHTTPRequestHandler):
    def reply(self, obj, code=200, mime="application/json"):
        data = obj if isinstance(obj,bytes) else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type",mime+"; charset=utf-8")
        self.send_header("Cache-Control","no-store")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy","default-src 'self'; img-src https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.send_header("Content-Length",str(len(data)))
        if code==401:
            self.send_header("WWW-Authenticate",'Basic realm="UnderTag"')
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        if self.headers.get("Host") not in (f"localhost:{PORT}",f"127.0.0.1:{PORT}"):
            self.reply({},403)
        elif not hmac.compare_digest(self.headers.get("Authorization","").encode(), AUTH.encode()):
            self.reply({},401)
        else:
            return True

    def do_GET(self):
        if not self.allowed():
            return
        files = {"/":("local.html","text/html"),"/app.js":("app.js","text/javascript"),
                 "/style.css":("style.css","text/css")}
        if self.path in files:
            name,mime = files[self.path]
            return self.reply(Path(__file__).with_name(name).read_bytes(),mime=mime)
        with s.connect() as db:
            if self.path == "/data":
                return self.reply(s.snapshot(db))
            if re.fullmatch("/history/[a-f0-9]{24}", self.path):
                points = s.history(db,self.path.split("/")[-1])
                row = db.execute("select seen,active from offers where id=?", (self.path.split("/")[-1],)).fetchone()
                seen = row[0] if row and row[1]==1 else None
                return self.reply(dict(points=points,stats=s.stats(points,time.time(),seen)))
        self.reply({},404)

    def do_POST(self):
        if not self.allowed():
            return
        if self.headers.get("Origin") != "http://"+self.headers["Host"] or self.headers.get("Content-Type")!="application/json":
            return self.reply({},403)
        try:
            length = int(self.headers["Content-Length"])
            if not 0 < length < 2048:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            with s.connect() as db:
                if self.path=="/save":
                    db.execute("update offers set saved=? where id=?", (int(bool(body["saved"])),str(body["id"])))
                elif self.path=="/rule":
                    word = body["keyword"].strip()[:100]
                    ceiling = s.cents(body["price"]) if body["price"] else None
                    if not (word or ceiling):
                        raise ValueError
                    db.execute("insert into rules(keyword,ceiling,lows) values(?,?,?)",
                               (word,ceiling,int(bool(body["lows"]))))
                elif self.path=="/remove":
                    db.execute("delete from rules where id=?", (int(body["id"]),))
                else:
                    return self.reply({},404)
            self.reply({"ok":True})
        except (ValueError, KeyError, TypeError, ArithmeticError, AttributeError):
            self.reply({},400)


if __name__ == "__main__":
    s.setup()
    if len(sys.argv)==3 and sys.argv[1]=="import":
        s.backfill(sys.argv[2])
        sys.exit()
    server = ThreadingHTTPServer(("127.0.0.1",PORT), Handler)
    print(f"Open http://127.0.0.1:{PORT}  •  Username matt",flush=True)
    if not os.getenv("UNDERTAG_PASSWORD"):
        print("Session password", PASSWORD,flush=True)
    threading.Thread(target=s.scheduler,daemon=True).start()
    server.serve_forever()
