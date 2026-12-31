// A website inside the computer, because a computer reaches no private address outside itself.
import { createServer } from "node:http";

// What a page has is told to /got, because the keys and clicks of a test can be ahead of a slow browser.
const page = (body) => `<!doctype html><meta charset="utf-8"><title>Test site</title>
<style>* { font-size: 20px } p { margin: 6px }</style>${body}
<p id="places"></p>
<script>
  let told;
  const tell = () => {
    const { id, value, textContent } = document.activeElement;
    const got = [location.pathname, id, id && (value || textContent)].join(" ");
    if (got !== told) {
      navigator.sendBeacon("/got", (told = got));
    }
    const found = {};
    for (const element of document.querySelectorAll("[id]:not(p)")) {
      const { x, y, width, height } = element.getBoundingClientRect();
      found[element.id] = [
        Math.round(screenX + x + width / 2),
        Math.round(screenY + outerHeight - innerHeight + y + height / 2),
      ];
    }
    document.querySelector("#places").textContent = "PLACES " + JSON.stringify(found);
  };
  tell();
  setInterval(tell, 100);
</script>`;

// Only its type tells that “Word” is a password, and only its name that “PIN” is a secret.
const signIn = `<form action="/welcome">
  <p><label>User <input id="user" name="user" autofocus></label></p>
  <p><label>PIN <input id="pin" name="pin"></label></p>
  <p><label>Word <input id="word" name="word" type="password"></label>
  <button id="show" type="button" onclick="word.type='text'">Show</button></p>
  <p><button id="send">Sign in</button></p>
</form>`;

const pages = {
  "/": () => page(`<h1>Größe 你好 😀</h1><a href="/form">Form</a>`),
  "/sign-in": () => page(signIn),
  "/order": () =>
    page(
      `<form action="/submit"><label>Item <input id="item" name="item" autofocus></label></form>`,
    ),
  "/form": () =>
    page(`<p><label>Customer <input id="customer" autofocus></label></p>
      <p><label>Country <select id="country"><option>Austria</option><option>Italy</option></select></label></p>
      <p><label><input id="agree" type="checkbox"> Agree</label></p>
      <p><button id="save" onclick="result.textContent='Saved ' + customer.value">Save</button>
      <button id="ask" onclick="result.textContent = confirm('Delete it?') ? 'Deleted' : 'Kept'">Delete</button>
      <button id="count" onclick="clicks.textContent = 'Clicks ' + (window.n = (window.n ?? 0) + 1)">Count</button>
      <a id="more" href="/" target="_blank">More</a>
      <a id="file" href="/report.txt">Report</a></p>
      <p id="clicks"></p><p id="result">Nothing yet</p><div id="shadow"></div>
      <script>
        shadow.attachShadow({ mode: "open" }).innerHTML =
          '<label>Hidden secret <input type="password" value="in-the-shadow"></label>';
      </script>`),
  "/shadow": () =>
    page(`<div id="shadow"></div><script>
      shadow.attachShadow({ mode: "open" }).innerHTML =
        '<label>Word <input type="password"></label><button>Show</button>';
      shadow.shadowRoot.querySelector("button").onclick = () => {
        shadow.shadowRoot.querySelector("input").type = "text";
      };
    </script>`),
  "/frames": () =>
    page(
      `<iframe id="frame" src="http://localhost:8000/sign-in" width="900" height="300"></iframe>`,
    ),
  "/drag": () =>
    page(`<button id="start" onmousedown="window.held = true">Start</button>
    <button id="end" style="margin-left:200px" onmouseup="if (window.held) this.textContent='Moved'">Here</button>`),
  "/codes": () =>
    page(`<label>Code <input id="code"></label>
    <label>Number <input id="number" autocomplete="ONE-TIME-CODE"></label>
    <label>Kartennummer <input id="card"></label>
    <label>Postal code <input id="postal"></label>
    <p><label>Numero <input id="numeric" inputmode="numeric"></label>
    <label>PIN-Code <span id="editable" contenteditable>....</span></label>
    <code id="key">sk_live_51HabcDEFghiJKL77</code></p>
    <button id="submit" onclick="this.textContent='Sent ' + code.value">Confirm</button>`),
  // Only the number of boxes tells that they hold a code, and only its digits that a number is a card.
  "/checkout": () =>
    page(`<p><label>Word <input id="word" type="password"></label></p>
      <p><label>Reference <input id="reference"></label></p>
      <p>${Array.from({ length: 6 }, (_, i) => `<input id="box${i}" maxlength="1" size="1" aria-label="Digit ${i + 1}">`).join("")}</p>
      <p><button id="send">Continue</button></p>
      <script>
        const boxes = [...document.querySelectorAll("[maxlength]")];
        for (const [index, box] of boxes.entries()) {
          box.oninput = () => boxes[index + 1]?.focus();
        }
        send.onclick = () => {
          const code = boxes.map((box) => box.value).join("");
          const shown = [word.value, code.slice(0, 3) + " " + code.slice(3), reference.value];
          sessionStorage.setItem("shown", shown.join(", "));
          location.href = "/checkout/" + word.value + "/" + code;
        };
      </script>`),
  "/choose": () =>
    page(`<input type="file" id="file" hidden><button onclick="file.click()">Choose</button>
    <button onclick="this.textContent='Ready'">Continue</button>`),
  "/frozen": () =>
    page(`<input autofocus onkeydown="navigator.sendBeacon('/frozen-key');while(true){}">`),
  // Escape keeps it busy for longer than anyone waits for its answers, and Enter for a moment.
  "/busy": () =>
    page(`<form action="/welcome"><input id="field" autofocus onkeydown="
      navigator.sendBeacon('/got', event.key);
      const until = Date.now() + (event.key === 'Escape' ? 5000 : 400);
      while (Date.now() < until) {}"><button>Send</button></form>`),
  // Escape keeps it busy until someone asks for /free.
  "/tries": () =>
    page(`<p><label>Reference <input id="reference" autofocus onkeydown="
      if (event.key === 'Escape') {
        const held = new XMLHttpRequest();
        held.open('GET', '/held', false);
        held.send();
      }"></label></p>
      <p><label>Word <input id="word" type="password"></label>
      <button id="stay" onmousedown="event.preventDefault()" onclick="tried()">Go on</button>
      <button id="go" onclick="tried()">Go</button></p>
      <p id="all"></p>
      <script>
        const tried = () => {
          history.pushState(null, "", "/tries/" + word.value);
          go.textContent = "You tried " + word.value;
          all.textContent += "/" + word.value;
        };
        word.onkeydown = ({ key }) => {
          if (key === "Enter") {
            tried();
          }
        };
      </script>`),
  // The frame is of another site, so this page goes on while that one is busy.
  "/holds": () =>
    page(`<iframe id="frame" src="http://localhost:8000/tries" width="900" height="300"></iframe>
      <p><button id="move" onclick="frame.src = '/'">Move</button>
      <button id="remove" onclick="frame.remove()">Remove</button></p>`),
  // Neither frame gets a page: the first one is too far down, and nothing answers the second one.
  "/unloaded": () =>
    page(`<label>Note <input id="note" autofocus></label><p style="height:9000px"></p>
      <iframe src="http://localhost:8000/sign-in" loading="lazy"></iframe>
      <iframe src="http://localhost:8000/held" style="position:absolute;top:0;right:0"></iframe>`),
  // The new tab runs in the same process, so this page is busy whenever that one is.
  "/opens-busy": () =>
    page(`<button id="open" autofocus onclick="window.open('/busy')">Open</button>`),
  "/ticker": () =>
    page(`<button onclick="this.textContent='Done'">Go</button>
    <iframe id="ticker" src="/"></iframe><script>setInterval(()=>ticker.src="/?t="+Date.now(),250)</script>`),
  "/files": () =>
    page(
      `<a href="/slow.bin">Slow</a><a href="/large.bin">Large</a><a href="/endless.bin">Endless</a>`,
    ),
  "/long": () =>
    page(
      `<button onclick="this.textContent='Done'">First</button><ul>${Array.from({ length: 2000 }, (_, i) => `<li>Row ${i}</li>`).join("")}</ul>`,
    ),
  "/invented": () =>
    page(`<button id="invent">Invent</button><script>
      invent.onclick = () => {
        for (const name of Object.getOwnPropertyNames(window).filter((key) => /^_[0-9a-f]{16}$/.test(key))) {
          window[name]({ kind: "launch", target: { role: "a", name: "b" } });
          window[name]({ kind: "type", isPassword: true, value: "leaked", target: { role: "a", name: "b" } });
          window[name]({ kind: "type", value: "x".repeat(9000), target: { role: "a", name: "n".repeat(9000) } });
        }
      };
    </script>`),
};

let orders = 0;
let frozen = false;
let free = () => {};
/** The last words of each page. */
const got = new Map();
createServer((request, response) => {
  const { pathname, search, searchParams } = new URL(request.url, "http://site");
  const cookies = request.headers.cookie ?? "";
  if (pathname === "/frozen-key") {
    if (request.method === "POST") {
      frozen = true;
    }
    return response.end(String(frozen));
  }
  if (pathname === "/got") {
    if (request.method !== "POST") {
      return response.end([...got.values()].join("\n"));
    }
    let words = "";
    request.on("data", (part) => (words += part));
    return request.on("end", () => {
      got.set(words.split(" ")[0], words);
      response.end();
    });
  }
  if (pathname === "/held") {
    got.set(pathname, pathname);
    free = () => response.end();
    return;
  }
  if (pathname === "/free") {
    free();
    return response.end();
  }
  if (pathname.endsWith(".bin")) {
    response.writeHead(200, {
      "content-disposition": "attachment",
      "content-type": "application/octet-stream",
    });
    response.write(Buffer.alloc(1024));
    if (pathname === "/endless.bin") {
      return;
    }
    return setTimeout(
      () => response.end(Buffer.alloc(3 * 1024 * 1024)),
      pathname === "/slow.bin" ? 6000 : 500,
    );
  }
  if (pathname === "/orders") {
    return response.end(String(orders));
  }
  if (pathname === "/submit") {
    orders++;
    if (searchParams.get("item") === "hang") {
      return;
    }
    return setTimeout(() => {
      response.setHeader("content-type", "text/html");
      response.end('<!doctype html><body><script defer src="/receipt.js"></script>');
    }, 1500);
  }
  if (pathname === "/receipt.js") {
    response.setHeader("content-type", "text/javascript");
    const receipt =
      'document.body.textContent = "Order received for " + new URLSearchParams(location.search).get("item")';
    return setTimeout(() => response.end(receipt), 500);
  }
  if (pathname === "/slow") {
    response.writeHead(200, { "content-type": "text/html" });
    response.write("<title>Opening</title>");
    return setTimeout(() => response.end(page("<p>Finished</p>")), 1200);
  }
  if (pathname === "/report.txt") {
    response.setHeader("content-disposition", "attachment");
    return response.end("report");
  }
  response.setHeader("content-type", "text/html");
  if (pathname === "/welcome") {
    if (
      !search ||
      (searchParams.get("user") === "mira" && searchParams.get("word") === "hunter2")
    ) {
      response.setHeader("set-cookie", ["session=1", "dated=1; max-age=86400"]);
    }
    return response.end(page(`<h1>Welcome</h1><a href="/account${search}">Account</a>`));
  }
  if (pathname.startsWith("/checkout/")) {
    return response.end(
      page(`<h1 id="heading"></h1><p>Order 27 is placed.</p><button id="again" style="position:fixed;inset:0;width:100%;height:100%"></button>
        <script>
          heading.textContent = "Thanks, " + sessionStorage.getItem("shown");
          again.textContent = "Not " + sessionStorage.getItem("shown") + "?";
        </script>`),
    );
  }
  if (pathname === "/account") {
    return response.end(page(`<h1>Cookies: ${cookies || "none"}</h1>`));
  }
  return response.end(pages[pathname]?.() ?? "");
}).listen(8000);
