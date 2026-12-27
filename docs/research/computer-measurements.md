# The computer of an agent, measured

26 December 2026 · One Mac with an M-series processor, 10 cores and Docker 29.8.2 through OrbStack, which had 16.8 GB of memory. The image is built from [`packages/computer`](../../packages/computer/Dockerfile) and follows the [plan](../architecture/agents.md#the-computer). **No Linux server was tested, neither Intel nor ARM.** Other work ran on the Mac at the same time.

| What                                             | First round               | Second round              |
| ------------------------------------------------ | ------------------------- | ------------------------- |
| Load of the Mac before waking                    | 15.8                      | 5.2                       |
| First start of a new container                   | 260 ms, 250 to 324        | 247 ms, 239 to 313        |
| Wake from sleep                                  | 288 ms, 277 to 298        | 306 ms, 298 to 469        |
| Of that, Docker starts the container             | 127 ms, 107 to 195        | 129 ms, 115 to 187        |
| First page after waking                          | 1,958 ms, 1,575 to 2,854  | 1,491 ms, 1,436 to 1,792  |
| Memory with only the control server              | 58 MB                     | 58 MB                     |
| Memory of one computer with two pages            | 720 MB                    | 728 MB                    |
| Memory of four computers at once, two pages each | 2,664 MB, 599 to 725 each | 2,659 MB, 603 to 720 each |

Times are the median, the fastest and the slowest of 7 runs in each round.

**The image** is 579 MB to download and takes 1,409 MB unpacked. Docker keeps both forms here and shows 2.07 GB.

## What limits these numbers

- **Waking** is Docker’s start of the container, then the start of Node with the control server. Closing the network takes about 30 ms of it. An earlier version loaded Playwright at the start and took 507 ms to wake on a busier Mac and 115 MB of memory. It is now loaded with the first page.
- **The first page** waits for the desktop and Chromium, and half a second of it is fixed.
- **Memory** is almost all Chromium and the desktop. An agent that only runs commands never starts them. Two pages take about 700 MB, so the limit of 4 GB leaves room for more tabs or a build. A server with 4 GB would hold four such computers only with little to spare.

## How it was measured

- `MEASURE=numbers.txt pnpm run test:computer` repeats all of it and adds the numbers to that file. The code is [`measure.ts`](../../packages/computer/test/measure.ts).
- **Containers have the limits of the plan**: 2 processors, 4 GB of memory, 1 GB of shared memory and 2,048 processes.
- **Waking** ends when the control server answers with the right key. Commands work from then on. The caller asks again every 50 ms, so a time can be that much too long. The image was already on the computer.
- **The first page** is a line of HTML without network. The time includes starting the desktop and Chromium, and a fixed wait of half a second for the page to settle.
- **Memory** is what the kernel counts for the container without files that it can drop at any time. The two pages are Wikipedia’s article on Vienna and the GitHub page of Node.js, five seconds after opening. The first computer was measured while three others ran only their control server.
- The numbers count only if the work happened. A page with less than 5,000 characters of text ends the measurement with an error.

## Intel

The image also builds for `linux/amd64`. It started on this Mac under emulation. A command ran, `https://example.com` answered, the server beside it did not, `sudo` could not open the network, a page opened with the desktop, and a sign-in survived sleep. The first page took 11 seconds there, and 33 on a busier Mac. That is the emulation and says nothing about an Intel server.

## Still open

- Everything on a small Linux server: wake time, memory, and whether the rules of the network work with its kernel and firewall.
- Pages that need much memory, such as video calls or large spreadsheets, and a computer that runs for days.
- How long the first download of the image takes. That depends on the connection.
