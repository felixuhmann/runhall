# Computers

A person sends files with a message to an agent, and everyone who sees the thread can download them. Each agent has a computer in Docker that keeps files and programs. Its settings show how it is and wake it up. No agent runs commands on it yet.

## Sub-features

- `attach` chooses, pastes or drops files at the message box and shows each upload. A failed one can be tried again or removed.
- `send` puts the files under the message, which needs no words. The box is locked while the first message is on its way. If the message does not arrive, its text and files are back.
- `download` saves a file. It never opens in the browser.
- `shared` says at `Only me` that everyone who uses a public agent shares its computer.
- `refuse` says why a dropped or pasted file cannot be added, such as in Ask.
- `state` says whether the computer is asleep, waking up or awake, how much its files take, and why it could not wake up.
- `wake` starts it.
- `lost` says that its files are gone and asks before it starts with an empty home folder.
- `without-docker` says why there is no computer and why no files can be added.

## How to get to it (user POV)

- `Add files` is the paper clip at the bottom left of the message box of an agent. Ask has none.
- The computer is under `Settings`, `Computer`. Someone who cannot change the agent finds `Computer` at the top right of its chat instead, with that tab alone.

## Driving it with verify-app

Preconditions:

- `pnpm run computer` has built the image. Mira owns the workspace at `$BRAIN`, Ana is a member, and `$DESK` is a public agent both can use, as in [Agents](agents.md).

```sh
attach() { # person, path of a file
  app as "$1" click "getByRole('button', { name: 'Add files' })"
  app as "$1" upload "$2"
}
```

- **Attach and send.** Write a small file `.local/verify/wages.csv`. Run `app as mira goto "$DESK"`, `app see mira "Message"` and `attach mira .local/verify/wages.csv`. `app see mira "Remove wages.csv"` finds it at the box. Run `tell mira "Check this"`. `app see mira "Download wages.csv"` finds it under the message.
- **Without words.** Attach another file and choose `Send` with an empty box. The thread shows the file alone. A new thread that starts like this has the name of the file in the sidebar.
- **Second view.** Open the same thread as Ana. `app as ana click "getByRole('link', { name: 'Download wages.csv' })"` saves the file. Send another `wages.csv` as Ana. It is called `wages 2.csv`.
- **Too large.** `mkfile -n 26m .local/verify/large.bin` and attach it. `app see mira "large.bin was left out"` finds the reason.
- **Locked.** Open a new thread and slow its first message down with `app as mira run-code "async page => { await page.route('**/conversations/*', async (route) => { await new Promise((done) => setTimeout(done, 9000)); await route.continue(); }, { times: 1 }); }"`. Send a message. Until the thread opens, the box takes no text and no file.
- **Shared.** Choose who sees the thread in the message box. `app see mira "shares its computer"` finds the sentence at `Only me`.
- **Wake.** Run `app as ana goto "$DESK"` and `app as ana click "getByRole('main').getByRole('link', { name: 'Computer' })"`. `app see ana "Asleep"`, then choose `Wake up`. `app see ana "Awake"` finds the result, and `app see ana "Its files take"` the size a moment later. After `app as mira goto "$DESK/settings/computer"`, `app see mira "Awake"` finds the same computer.
- **Sleep.** Run `app computer sleep "$DESK"`. Both see `Asleep` within five seconds.
- **Lost.** Run `NAME=$(app computer lose "$DESK")`. It removes the container and the volume. Choose `Wake up` as Mira. `app see mira "The files of this computer are gone"` finds the alert. Choose `Start with an empty computer` and `confirm mira "Start empty"`. `app see mira "Awake"` finds the new one.
- **Removed.** Delete the agent as Mira. Within a minute `docker ps --all --filter name="$NAME"` lists nothing.
- **Without Docker.** Add `DOCKER_SOCKET=` and `COMPUTER_IMAGE=` in front of `app up`. `app see mira "There are no computers here"` finds the reason in the settings, and `Add files` is disabled and says why.
- **Proof.** Run `app proof` for the box with files, a failed upload, the message with files, and each state of the computer, on a desktop and a phone, light and dark.

## Gotchas

- Never pick a container by its age, its image or its name alone, because other checkouts and installations have computers in the same Docker. `app computer` finds the one of an agent in the database of this copy, and changes nothing unless the container and the volume carry its ID and the label of this installation. It refuses an agent with several computers.
- The first start and the first one after an update take longer, because the container is made again.
- `app down` removes the computers of this copy.
