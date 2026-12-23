<div align="center">

<img src="assets/favicon.svg" width="56" alt="Margin" />

# Margin

**Write without the noise.**

A quiet typewriter that lives in your browser.
No tabs, no pings, no autocorrect. Just keys, ink and a fresh sheet.

<br />

<img src="assets/og-image.png" width="760" alt="The Margin home page" />

</div>

<br />

## About

Margin is a writing desk for people who want to slow down. It behaves like a
real machine, not a text box that looks like one. The carriage moves, the bell
rings near the end of the line, and Backspace steps back without erasing, so
mistakes are typed over or covered with correction tape.

Everything runs in the browser. There is no account, no server and no tracking.
Your pages are saved on your own device.

<br />

## Features

**The machine**

- A real carriage: fixed columns, margin stops, a bell near the right margin and a manual return
- No delete. Backspace steps back and letters strike over each other, as on paper
- Correction tape, tab stops, margin release and paper feed
- A full on-screen keyboard you can type on with a mouse or a finger
- Ink that varies from stroke to stroke, and a ribbon that slowly wears out

**The desk**

- Three typefaces: Special Elite, Courier Prime and Courier New
- Black or red ink
- Five paper stocks: Cream, White bond, Legal pad, Ruled and Scalloped
- Single, one-and-a-half or double line spacing
- Mechanical sound made in real time, with three machine voices (Classic, Office, Portable) at a soft or loud level
- Night mode with a working desk lamp, and a focus mode that hides everything but the page

**Writing habits**

- Words per minute, time spent writing and words added in this sitting
- A word goal and a writing timer
- A seven-day record of the days you wrote

**Your pages**

- The drawer keeps finished pages, each one restored exactly as it was left
- Read the whole page in a clean reading view
- Save as plain text, an image or a PDF, each stamped with the word count and date
- Replay the typing, keystroke by keystroke

**Send as a letter**

- Fold the page, seal it with wax, address the envelope and post it as a link
- The person who opens the link receives a sealed envelope, breaks the seal,
  reads the letter and can watch it being typed

<br />

## Keyboard shortcuts

| Action                  | Keys              |
| :---------------------- | :---------------- |
| Carriage return         | `Enter`           |
| Step back (no erase)    | `Backspace`       |
| Correction tape         | `Del`             |
| Tab stop                | `Tab`             |
| Margin release          | `` ` ``           |
| Roll or feed the paper  | `Up` / `Down`     |
| Save the page           | `Ctrl` + `S`      |
| Night mode              | `Ctrl` + `J`      |
| Focus mode              | `Ctrl` + `.`      |
| Stop typing or a replay | `Esc`             |

On macOS, use `Cmd` in place of `Ctrl`.

<br />

## Getting started

Margin has no build step and no dependencies to install.

```bash
git clone https://github.com/Gopikalyan19/margin-typewriter.git
cd margin-typewriter
```

Then open `index.html` in a browser. It works straight from the file.

Letter links can only be opened by other people once the site is online. To publish it with GitHub
Pages, open **Settings → Pages**, choose the `main` branch and the root folder, and save.

<br />

## Project structure

```
margin-typewriter/
├── index.html              Home page
├── typewriter.html         The typewriter
├── css/
│   ├── fonts.css           Special Elite and Courier Prime, embedded so they load from a file
│   ├── home.css            Home page styles
│   └── typewriter.css      Machine, paper, drawer, reader and envelope styles
├── js/
│   ├── tailwind.config.js  Shared colours and typefaces
│   ├── home.js             Home page: hero typing, night mode, navigation
│   └── typewriter.js       The machine, sound, pages, export and letters
└── assets/
    ├── favicon.svg         Tab icon
    └── og-image.png        Link preview image
```

<br />

## Built with

- HTML, CSS and plain JavaScript
- [Tailwind CSS](https://tailwindcss.com) from its CDN
- Web Audio API for the machine sounds
- Canvas for the image and PDF exports
- `localStorage` for saving pages and settings

<br />

## Privacy

Margin has no backend. Pages, settings and your writing record stay in your browser's local storage
and never leave your device. A letter link carries the letter inside the link itself, so it is only
seen by the people you send it to.

<br />

## Credits

- **Special Elite** by Astigmatic, Apache License 2.0
- **Courier Prime** by Quote-Unquote Apps, SIL Open Font License 1.1

<br />

<div align="center">
<sub>Made for slow, deliberate writing.</sub>
</div>
