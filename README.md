# Note Web

A fast note-taking web app with two kinds of pages:

- **Notes**: rich text with Markdown-style shortcuts, checklists, highlights and pictures.
- **Boards**: an infinite grid where you drag boxes around and connect them with lines. A box can be a plain box (title, description, optional picture) or a **note box**: no title, just a note (lists, checklists, headings, highlights). You can also write **free text** anywhere on the grid, with bullet points and checklists and no box around it. Boxes gently float in a slow wave, and light pulses run along the lines. Both effects can be turned off in Settings.

There's no build step, no dependencies and no server. Everything saves automatically in your browser: pages go to localStorage and pictures to IndexedDB.

## Run it

Open `index.html` in a browser. That's it.

To serve it locally instead (optional), run `python3 -m http.server` and visit http://localhost:8000.

> Your data lives in the browser you use. To back it up, use **Export** at the bottom of the sidebar or in Settings → Data. It downloads a JSON file that includes your pictures. **Import** restores a backup or merges it in, for example to move your notes to another computer.

## Moving around

| Action | How |
| --- | --- |
| Quick switcher (search everything, run commands) | **Ctrl+K** or **Ctrl+P**. Pressing Enter right away jumps back to the previous page. Start with `>` to list commands only |
| Previous / next page | **Alt+↑ / Alt+↓** |
| Previous / next page of the same kind | **Alt+Shift+↑ / ↓** (note → note, board → board) |
| Jump to page 1–9 | **Alt+1…9** (hold Alt to see the numbers in the sidebar) |
| All pages (card grid) | **Alt+A**, or *All pages* in the sidebar |
| New note / new board | **Alt+N** / **Alt+B** |
| Pin / rename | **Alt+P** / **F2** |
| Undo / redo | **Ctrl+Z** / **Ctrl+Y** (also brings back deleted pages) |
| Delete what you clicked | **Backspace** or **Delete**: boxes, lines, pictures, sidebar pages, cards. While you're typing in a box these keys edit the text: press **Esc** first (the box stays selected), or press Backspace in an empty box to remove it |
| Sidebar / settings / shortcut list | **Ctrl+\\** / **Ctrl+,** / **Ctrl+/** |

## Boards

| Action | How |
| --- | --- |
| New box | Double-click the canvas, press **B**, or use the box button in the tool dock on the left |
| New note box | Press **N**, or use the note-box button in the dock (or right-click the canvas). Type `-` or `[]` then a space for lists and checklists, `#` for a heading, `>` for a quote. **Ctrl+B / I**, **Ctrl+Shift+H** to highlight, **Ctrl+Shift+7 / 8 / 9** for lists. Click a tick box to tick it. Long notes scroll inside the box. **A+ / A−** in the bar at the bottom (or **Ctrl+Shift+. / ,**, or right-click) makes one box's text bigger or smaller; Settings → Boxes → *Note box text* sets the size for all of them |
| Write anywhere (free text) | Press **T** to write where the mouse is, or pick the **Text** tool in the dock (the *T* button) and click anywhere on the grid (or right-click → *Write text here*). There's no box: just your text on the grid. The same shortcuts as note boxes work: `-` then space for bullet points, `[]` then space for a checklist, `#` for a heading, **Ctrl+B / I**, highlight, **A+ / A−** for bigger or smaller text. The text is as wide as it needs to be; drag its corner to set where it wraps. Pick a colour to tint it. Move it, connect it with lines, copy or delete it like any box. **Tab** starts a new piece of text beside it, joined by a line. Text you leave empty disappears |
| Plain box ↔ note box | Right-click a box → *Turn into note box* / *Turn into plain box*. The title becomes a heading at the top of the note, and back |
| Free text ↔ boxes | Right-click free text → *Put in a note box*. Right-click a box → *Turn into free text* (boxes without a picture) |
| Edit title / description | Double-click a box (the cursor goes where you clicked), or select it and press **Enter**. Enter in the title jumps to the description; Esc or Ctrl+Enter finishes |
| Move | Drag a box. It snaps to the grid; hold **Alt** to place it freely. **G** turns snapping on or off |
| Connect two boxes | Drag a dot on a box edge onto another box, or **Shift**+click both boxes and press **Space** |
| Chain several boxes | **Shift**+click them in order, then press **Space** to get A→B→C |
| New connected box | Drag a dot onto empty space, or select a box and press **Tab** |
| Remove a line | Hover it and click the **×**, **Alt**+click it, or click it and press **Backspace**. To remove every line between the selected boxes, use **Remove lines** in the selection bar |
| Line label / style | Double-click a line to label it. Click it to get arrows, dashes, reverse and colour |
| Snip tool | Press **S** and drag a frame around boxes. Then drag the frame to move them all, or copy, cut, recolour or delete them |
| Pictures | Press **I**, paste an image, or drop image files on the board. Drop one picture on a box to put it in that box |
| Lock the board | Press **L**, or use the lock button. The view freezes (no scrolling, panning or zooming) and nothing can be moved or edited until you unlock it. You can still select and copy boxes |
| Copy / cut / paste | **Ctrl+C / X / V**. Pasting plain text makes a new box |
| Duplicate / select all | **Ctrl+D** / **Ctrl+A** |
| Nudge | Arrow keys (**Shift** for bigger steps) |
| Pan / zoom | Scroll or **Space**+drag to pan. **Ctrl**+scroll, **+ / − / 0** or **Shift+1** to zoom; Shift+1 fits everything |
| Menus | Right-click a box, a line or the canvas |
| Space background | Settings → Appearance → *Background: Space* (or right-click a board's canvas → *Space background*). It goes behind every page: notes, boards, All pages. Stars drift a little as you pan a board or scroll a page, a black hole turns and wanders in the back (quieter behind notes, and it can be switched off), toolbars turn to frosted glass, and on boards the grid stays faint until something moves. With the light theme the pages turn dark in space so everything stays readable; the sidebar stays light |

## Notes

Type these at the start of a line, then a space:

| Type | Get |
| --- | --- |
| `#` `##` `###` | Headings |
| `-` or `*` | Bullet list |
| `1.` | Numbered list |
| `[]` | Checklist (click the box to tick it; the boxes sit on the right, or on the left if you prefer: Settings → Notes) |
| `>` | Quote |
| ```` ``` ```` | Code block |
| `---` | Divider |
| `` `code` `` | Inline code |

Keyboard shortcuts:

| Keys | Does |
| --- | --- |
| **Ctrl+B / I / U**, **Ctrl+Shift+X** | Bold, italic, underline, strikethrough |
| **Ctrl+Shift+H** | Highlight. The arrow next to the highlighter in the toolbar picks the colour or removes a highlight |
| **Ctrl+E** | Inline code |
| **Ctrl+K** (with text selected) | Add a link (Ctrl+click opens it) |
| **Ctrl+Alt+1 / 2 / 3 / 0** | Heading 1–3 / normal text |
| **Ctrl+Shift+7 / 8 / 9** | Numbered list / bullets / checklist |
| **Ctrl+Shift+L / E / R** | The current line (or the selected lines, or one list item): all the way to the left side / centred / all the way to the right side. The same keys again put it back. Also the align button in the toolbar |
| **Ctrl+Enter** | Tick a checklist item |
| **Ctrl+Shift+I**, paste or drop | Add a picture. Click a picture to resize it, move it left / centre / right, open it or delete it |
| **Tab / Shift+Tab** | Indent / outdent list items |

**Lines from pictures.** Click a picture, press the connect button in its toolbar, then click a paragraph, heading or list (a bullet, numbered or checklist connects the whole list). A curved line runs through the margin from the picture to a bracket beside that text, and it follows the text as you write. A picture can have several lines. To remove one, hover it and click the **×**; *Remove lines* in the picture's toolbar removes all of them. Clicking a connected paragraph again while connecting also removes its line. Esc cancels.

**Layout and alignment.** Settings → Notes → *Layout* (also at the bottom of the align button's menu) sets it for every note:

- **Side**: the note starts at the left edge, lined up under the toolbar's H1 button.
- **Middle** (the default): a column in the middle of the page.
- **Centred**: every line centred.

Single lines and headings can still differ. Ctrl+Shift+L sends a line all the way to the left side, under H1, even when the note is in the middle. Ctrl+Shift+R sends it to the right side, and Ctrl+Shift+E centres it. Pictures and checklists move with the text; code blocks stay on the left. The note's **title** can move too: point at it and use the small buttons above it, press the same keys while typing in it, or use *Title* in the align button's menu. Selecting the whole note (Ctrl+A) and pressing Ctrl+Shift+L / E / R moves the title along with every line.

## Settings

Open Settings with **Ctrl+,** or the gear button in the sidebar. It has these sections:

- **Appearance**: theme, background (plain, or **space** behind every page) and its black hole, accent colour, animations on or off, and the app font.
- **Boxes**: design (card, solid, outline, sticky note, minimal), floating (off, calm, lively), font, corner roundness, shadows, text size, note box text size, width and default colour.
- **Lines**: shape (curved, straight, elbow), thickness, default colour, arrow head, arrows on new lines, light pulses, animated flow.
- **Canvas**: grid style, grid size, snapping.
- **Notes**: font, text size, page width, layout (side, middle, centred), tick boxes (right or left), spell check.

There are nine fonts to choose from: Default, Rounded, Geometric, Classic, Book, Storybook, Code, Typewriter and Handwritten. Each section can follow the app font or use its own. Each choice lists similar fonts for Windows, Mac and Linux, so it looks close to the same everywhere.
- **Shortcuts**: the full list.
- **Data**: storage used, export and import, delete everything.

## Files

```
index.html             page layout
css/styles.css         all styling (dark + light theme, animations)
js/util.js             small helpers (ids, escaping, time formatting, toasts)
js/icons.js            inline SVG icons
js/settings.js         settings: defaults, saving, applying them to the page
js/store.js            data model, saving to localStorage, import/export
js/images.js           picture storage (IndexedDB)
js/menu.js             right-click menus and tooltips
js/notes.js            note editor: formatting, highlights, pictures, undo
js/board.js            board: boxes, lines, snip tool, lock, pictures, pan/zoom, undo
js/home.js             "All pages" card grid
js/palette.js          quick switcher (Ctrl+K)
js/settings-panel.js   settings window
js/app.js              sidebar, page switching, global shortcuts, theme
```
