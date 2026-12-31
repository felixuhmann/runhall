# The browser and desktop

The [control server contract](src/contract.ts) says what to send and which requests are safe to repeat. The browser, desktop and home folder belong to one computer. Its threads share sign-ins.

Each folder in `src` has one subject. `main.ts` starts everything, `http` has the routes, and `lifecycle.ts` decides about sleep. `commands` runs shell commands, `desktop` has the screen and its viewers, `browser` has Chromium, its tabs and what agents do in them, and `takeover` has who drives, recordings and what is masked in them. `page` runs in the web pages, so only that folder is checked with the types of a browser. `container.ts` is what the worker tells Docker, and nothing in the computer uses it.

- Each thread has its own tab. New tabs open in the background. References last until the main page navigates or the element disappears. Approved actions check the element against the line on the card again before acting. A popup becomes the thread’s tab until it closes. Chromium keeps sign-ins across sleep, but the thread has to open its page again.
- Downloads from a thread land in `~/threads/<thread>/`. The page notes give the destination at the start and confirm when the file is ready. The status counts unfinished downloads. A download stops after 30 minutes or above 100 MiB. A second file with the same name gets a number. A download from a tab without a thread goes to `~/Downloads/`.
- Send the thread ID with every screen request, including a look, as `?thread=<thread>`. When Chromium is active, input brings the thread’s tab to the front. It gets a `busy` answer if that fails or another run has the mouse. A busy tab is still doing the previous action. Read again shortly.
- The relay checks who may watch or take over. When someone takes over, only that person’s connections with permission to act stay open. The server withholds pending answers. A browser action has 30 seconds to finish. When a person takes over, it gets at most two more seconds before the server closes the tab and lets the person type.
- Hand-back or five minutes without a key or button ends the takeover and any recording. A recording begins with the address in front, also when that page alone is too busy to answer. With several busy pages it begins without one. Further keys that a page gets while the next one takes its place can be missing, and so can everything that a page is still too busy to handle when the recording ends. A recording keeps labels and actions. Passwords, sign-in codes and card numbers are masked in memory before the recording leaves the computer, also where a later address or page repeats them. A recording that nobody fetches is forgotten five minutes after its end.
- Takeover blocks the browser and screen tools. Commands keep running and share the desktop. People should only use accounts they are willing to share with everyone who uses that computer.

## Memory with several tabs

On 26 December 2026 on an ARM Mac with OrbStack, one computer used **438 MiB with one tab, 549 MiB with four and 743 MiB with eight**. Each tab showed the same local page of 2,000 rows. The [measurement](test/measure.ts) counts the whole container, including the test site, five seconds after opening each set of tabs. It subtracts inactive file pages. More demanding sites can use much more memory.

Run `MEASURE=numbers.txt pnpm run test:computer -t "one, four and eight tabs"` from the repository root to repeat it. See also the [measurements with several computers](../../docs/research/computer-measurements.md).
