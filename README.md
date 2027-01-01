# Agent Office

A live pixel office for the AI models on your own computers. Every model is somebody at a desk: they sit down when they work, and wander off for coffee when they do not. Chat with them, have pictures drawn, and watch from your phone.

![The office, with a chat open](docs/office.jpg)

- **Your name on the wall.** The office carries your company's name. Change it any time in Settings.
- **Up to six computers.** Decide whose model answers whom by drawing wires.
- **Windows, Mac and Linux**, and any phone or tablet to watch on.
- **Private.** It runs on your own computer. Nothing goes to a cloud, and there is no account.
- **Ad blocker, if you have one.** Link your AdGuard Home and a Shield button shows what it blocked, lets a site through for a while, or pauses it. Optional.
- **Nothing to build.** It needs Python 3.9 or newer, and no other packages.

## Start

1. Install [Python](https://www.python.org/downloads/) if you do not have it.
2. Download this repository (Code, Download ZIP) and unpack it, or clone it.
3. Open the file for your system:

| System | Open |
|---|---|
| Windows | `Start on Windows.bat` |
| Mac | `Start on Mac.command` (the first time: if macOS blocks it, allow it in System Settings, Privacy & Security) |
| Linux | `./start-linux.sh` |

The office opens with a setup that takes you through seven steps:

1. **Company.** Type the name and see it light up on the wall.
2. **Computers.** Just this one, or more. With [Tailscale](https://tailscale.com) you pick them from a list; you can sign in to it from here.
3. **Models.** The office finds the model programs on each computer. You choose one for chat and one for pictures.
4. **Connections.** Draw a wire from each computer to the model that should answer it.
5. **Screens.** Scan a code with your phone to watch and chat from there.
6. **Ad blocker.** Optional: link an AdGuard Home you already run, or skip it.
7. **Finish.** Every chat connection is tried for real.

All of this stays available under **Settings**.

![Drawing wires between computers and models](docs/connections.jpg)

You only install Agent Office on one computer, the one that stays on. The others just need their model program running.

## Which model programs work

| For | Programs |
|---|---|
| Chat | Ollama, LM Studio, llama.cpp, and others with an OpenAI-style address (`/v1/chat/completions`) |
| Pictures | Programs with the Stable Diffusion web UI's address (`/sdapi/v1/txt2img`), such as AUTOMATIC1111 or Forge started with `--api`, and the server of stable-diffusion.cpp |

A model on another computer must accept connections from your network. The setup says how when it finds nothing.

## Using it

- Click a desk, or a name at the bottom, to open that computer's chat. **Clear chat** forgets everything and starts fresh.
- Write `/image` and a description to have a picture drawn, or open **Pictures**.
- If you use Claude Code on this computer, its sessions can take desks too. You choose this in the first step.
- Other programs can use your wires: step 5 gives each computer an OpenAI-style address and a key.

## Who can see it

Only the computer it runs on, until you add a screen. Each screen gets its own key, inside its link and code; remove the screen and it is shut out at once. Screens can watch, chat and ask for pictures, but not change settings.

- **Tailscale** links are encrypted and work away from home.
- **Wi-Fi** links are not encrypted. Use them only on a home network you trust.

Every picture request is checked first, so that nobody in it is or looks under 18. If the check cannot be made, nothing is drawn.

## The ad blocker

This step is optional, and nothing changes if you skip it. It needs an [AdGuard Home](https://github.com/AdguardTeam/AdGuardHome) you already run; the office does not install one. Once it is linked, the office gets a Shield button:

- **Review:** blocked sites that an app may need. Allow one for 15 minutes, 1 hour or always, or keep it blocked.
- **Threats:** what your malware, phishing and scam lists stopped. These can only be allowed for 15 minutes.
- **Ads** and **Allowed:** everything else that was blocked, and what you let through.
- **Pause:** stop blocking for 5 or 15 minutes. AdGuard Home turns itself back on.
- **Sound:** the office's own computer plays a short sound when something new waits under Review or Threats, also when the window is minimised. Each site sounds once.

What you allow counts for every device that uses the blocker. Shield only adds and removes its own rules, never yours. The office has to be open to end an allowed time; when you close it, what was allowed for a while is blocked again. If it was cut off, that happens the next time it opens.

Only the office's own computer can see which sites were blocked and use these buttons. Other screens see the totals. The name and password of AdGuard Home stay in `data/office.json` on that computer.

A site counts as a threat when the list that blocked it has a word like "malware", "phishing", "scam" or "threat" in its name, so turn on such a list in AdGuard Home.

These pictures use made-up data.

| Review | Threats | Pause |
|---|---|---|
| ![A blocked site that an app may need, with buttons to keep it blocked or allow it for 15 minutes](docs/shield-review.jpg) | ![Blocked phishing and scam sites](docs/shield-threats.jpg) | ![Pausing the ad blocker for 5 or 15 minutes](docs/shield-pause.jpg) |

## Good to know

- Chats, pictures, keys and settings are in the `data` folder next to the program. It is never part of the repository. Delete it to start over.
- To update, replace the other files and keep `data`.
- Options: `python office.py --port 9000` for another port, `--no-window` to run without opening a browser.
- `python tests.py` checks everything with pretend models.

## Licence

[MIT](LICENSE)
