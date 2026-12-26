# How it works

This is the reference for how code becomes a pattern and how the editor writes code. The code is the authority; this explains its rules in one place.

## Source material

The look comes from a book of counted cross-stitch charts in an Eastern European folk style: square grid, a bold line every ten cells, white ground, and five colours on every page (white, black, red, yellow, green) with orange as the commonest extra. Designs there are spot motifs, bands, framed panels and all-over fields, nearly always mirror-symmetric in two directions. The charts carry no meaning or reading order of their own, so the encoding below is a design, not a decoding.

## From code to picture

```
source text → parser → syntax tree → shared tree → grid of colour indices → PNG
```

- **Parsers.** Lezer, pinned: `@lezer/python` 1.1.18 and `@lezer/javascript` 1.5.1. The page loads them from jsDelivr; the tests use the same versions from npm.
- **Language** (`readCode` in `read.js`). JavaScript is read with the `jsx` dialect. TypeScript is read with the `ts` dialect, or with `jsx ts` when that fails on less of the text, which is how TSX is told apart. Left on Auto, the text is guessed to be Python or JavaScript, and TypeScript is tried when JavaScript does not read cleanly. TypeScript's own statements (interfaces, type aliases, enums) are drawn as the cross for "other expression".
- **Shared tree** (`toIR` in `pattern.js`). Python and JavaScript are reduced to one list of statements. Each has a kind `t`, a `name` used for colour, a `weight` (how much syntax it holds) and `at`, its position in the text.
- **Grid** (`buildPattern`). Cells hold colour indices. It also returns `boxes`, the cell rectangle of every statement with its `at` and the motif drawn there, which is how a tap on a motif finds its line and can say what the motif stands for.
- **PNG** (`renderIndexed`, `encodePNG`). The page writes 8-bit palette PNG files itself, so a pattern can be any height. Long patterns are drawn as stacked sections.

### Colours

Six colour indices: 0 paper, 1 black, 2 red, 3 yellow, 4 green, 5 orange. The image palette adds a thin and a bold grid line.

A name picks a colourway: an ordered triple of three different inks from red, yellow, green and orange. The name is lower-cased, stripped to letters and digits, and hashed (FNV-1a), so `load_items` and `loadItems` get the same colours in either language. There are 30 entries: the 24 triples, with the six red-led ones listed twice so red stays the commonest main colour.

### Motifs

One motif per statement, 9 × 9 cells unless noted.

| Statement | Kind `t` | Motif |
| --- | --- | --- |
| function starts | `fn` | star |
| assignment | `assign` | square, with a 3 × 3 centre |
| call | `call` | ring |
| if, switch, match | `branch` | diamond |
| for, while | `loop` | square spiral |
| try, with | `guard` | T-mark |
| return, yield | `ret` | tooth |
| raise, throw | `raise` | X |
| other expression | `expr` | cross |
| pass, break, continue | `jump` | dot (3 wide) |
| comment | `comment` | checker (5 wide) |
| docstring | `doc` | hatch (5 wide) |
| import | `import` | sprig, in a fringe at the top of the page |

The centre of a square says what was assigned: a dot for a plain value, a small ring for the result of a call (in the callee's colour), a plus for a calculation.

### Layout

- A file is a stack of bands, read top to bottom.
- A top-level function is a closed panel: rails above and below, spines at the sides. Its statements run left to right and wrap into rows.
- Nesting is drawn as frames around the statements inside a block. Frame colour says what kind of block: black for one arm of a branch, red for a loop body, green for a try or with body, orange for a function inside a function. A frame sits two cells outside the tallest thing in it.
- A class is a panel with a double frame around its methods.
- Code outside any function is a band with dotted black rails.
- Rows never start or end on a stub: a frame is not broken right after it opens or just before it closes, and a block header stays with its frame.

### Styles

**Plain.** Structure only, as above.

**Code detail.** More of the code is drawn.

- A statement holding 20 or more syntax nodes is drawn at double size.
- The centre of a square shows the kind of value: dot for a number, bar for text, four corners for a list, dict, tuple or set.
- A name written again, or changed with `+=` and the like, is a hollow square.
- The centre of a ring holds one dot per argument, up to five.
- A condition with `and` or `or` is a diamond with a plus. A bare return is a hollow tooth.
- Panel rails grow teeth with the number of block arms in the function: dotted up to 2, small teeth up to 7, large teeth beyond.
- Decorators are sprigs on the panel; an async function has a forked sprig.
- Repeated code is drawn on a black ground.

**Chart look.** Composed like the source charts.

- The page is mirrored left to right and is at least 80 cells wide.
- A function of one to three plain statements and no blocks folds into a four-fold medallion.
- A class is a field filled with its colour. An ink equal to the ground is drawn white.
- Function and class names are spelled along the rails (see Seeds).
- A number or a piece of text given to a name is drawn as a square (see Seeds).

### Seeds: letters and numbers as motifs

A value is written into one eighth of a square and mirrored eight ways, so every value is its own small four-fold motif.

- **Letter.** 5 × 5, six free cells, one ink: 63 shapes, none blank. `a`–`z` are 1–26, `A`–`Z` 27–52, `0`–`9` 53–62, and anything else is 63, drawn as the underscore. Letters sit six cells apart. A name too long for its rail is cut and ends in two dots.
- **Number.** 9 × 9, fifteen free cells, each empty or one of the four inks: base 5, lowest digit at the centre, so a bigger number reaches further out and zero is empty. Exact for whole numbers below 5^15 (30,517,578,125). It sits in an 11 × 11 square outlined in the name's colour. A negative number has a black ground. A decimal has open corners and keeps its digits only.
- **Text**, and numbers too large to draw: a hashed filling that cannot be read back. Text has a dotted outline and a bar above and below, one cell for every four characters, up to eleven.

### Finding your way in a long pattern

- **Tap a motif.** Its line shows in a bar at the bottom of the screen with what the motif stands for. In the editor the bar offers Edit this step.
- **Jump list.** `outline` in `pattern.js` lists every function and class that has a panel of its own, methods as Class · method. The list sits beside Back to top while the pattern is on screen; choosing a name scrolls to its panel and marks it.
- **Sections.** A long pattern is drawn as stacked images of about 8,000 pixels each. They are shown as they are made, with a count, so the top of a long file appears at once.
- **Reading guide.** It can be hidden, and the picture then takes the whole width of the page. The choice is kept in the browser.

### Looking inside a motif

A motif stands for a whole statement and hides what the statement says. Look inside draws that one statement so that nothing is left out (`inside.js`). The page finds the statement by where the motif's statement starts in the text, the same position that links a motif to its line.

**Taking the statement apart** (`partsAt`). The syntax tree gives the parts in the order they are written:

| Part | What it is | Examples |
| --- | --- | --- |
| name | a name the code gives or uses | `total`, `item`, `load_items` |
| word | a word of the language | `if`, `return`, `def`, `const`, `True` |
| number | a number | `3`, `0.25`, `0x1F` |
| text | text in quotes, with its quotes | `"qty"`, the fixed pieces of an f-string or a template |
| note | a comment | `# Read the file.` |
| sign | everything else that is written | `=`, `+`, `(`, `==`, `=>` |
| block | the statements inside | the body of an `if` or of a function |

Spaces and line breaks between parts carry no meaning and are dropped. Inside text and comments every space, tab and line break is kept. A block is not drawn again, because its statements have motifs of their own; one mark stands for it. An `if` shows all its arms, `elif` and `else` included, since the arms have no motifs of their own. A function keeps its decorators. What the tree does not name, such as the pieces of text between the values of an f-string, is taken from the text itself, so no character can fall between two parts.

**The tiles** (`tilesOf`). Every character has a tile of 5 by 5 cells.

- A letter or a digit has the seed it has on the rails of Chart look. It is drawn in the first colour of its part, and in black in a word of the language.
- A sign is a small black picture of itself: a plus looks like a plus. Space, tab and line break have pictures too.
- Any other character, such as an accented letter, is a dotted square of 11 cells around the seed of its number in Unicode.
- A whole number written plainly, below the limit of the number seed, is one number square. Any other number (`0.25`, `0x1F`, `1_000`) is spelled out, because its square would not say how it was written.

Three signs, `+`, `*` and `#`, have the same shape as a letter's seed, because 63 of the 64 symmetric shapes are letters. They are told apart by colour and line: a coloured tile is a letter or digit; a black tile over a solid black line is a letter of a word; any other black tile is a sign.

**The lines under the tiles** say what kind of part the tiles belong to.

| Line | Part |
| --- | --- |
| solid, in the part's second colour | a name; the colours are the ones the name has everywhere |
| solid black | a word of the language |
| dotted, coloured | text |
| dotted, black | a comment |
| dashed, coloured | a number that is spelled out |
| none | a sign, a number square, a block mark |

Below that comes one line for every bracket the tile sits inside, so brackets inside brackets stack up: black, red, green, orange, as the frames of the pattern are. The line starts under the opening bracket and ends under the closing one.

**Layout** (`drawInside`). Tiles run left to right, one cell apart inside a part and three between parts, and wrap at the page width: 54 cells on a phone, 84 otherwise. A part that fits on one row is not broken; a longer one, such as a docstring, wraps where the row ends.

**Reading it back.** `test/inside.test.mjs` reads every drawing back from its cells, by the rules above, and compares it with the statement. So the picture holds the statement in full, apart from the blanks between its parts.

**In the page.** The bar that appears when a motif is tapped has a Look inside button. The box shows the statement's code, with blocks shortened to "…", and its picture. Tapping a tile says which character it is and which part it belongs to.

### Sound to draw

Sound is the third way in, beside code and motifs. It is drawn with what the patterns already have: the letter tiles, the four inks, the signs, lines under tiles and frames (`sound.js`).

**The mapping.** Each thing about the sound has a place of its own in the picture, so the parts can be read one at a time.

| In the sound | In the picture |
| --- | --- |
| a sound as it starts | a medallion, 9 by 9 cells, symmetric like the motifs |
| which note | the middle of the medallion, 5 by 5: the 63 letter tiles stand for 63 notes. C2 (65 Hz) has the tile of `a`, and each semitone up takes the next tile through a to z, A to Z, 0 to 9 and `_`, which is D7 (2,349 Hz). Notes outside that range take the nearest tile |
| the name of the note | its colours. A note has three inks, used from the outside of the middle inward. The twelve names have twelve different pairs of main and second ink, the same in every octave, as a name in code has the same colours wherever it appears |
| how loud | the ring around the middle: none, four marks, dotted, whole, for quiet, soft, strong, loud |
| how bright | the points outside the ring: none, four, eight. A dark sound is oo or a hum; a bright one is ee or a whistle |
| how long | one bead after the medallion for each further eighth of a second, on a string from the medallion, so a held sound is seen as one thing. The size of a bead is the loudness of that moment |
| a little sharp or flat | the bead sits a row above or below the string, so a wavering note goes up and down |
| other notes sounding with it, a chord | small tiles right after the medallion, one for each other note, at most two. Each is the middle of that note's own medallion, in its colours. One sits on the string; two sit above and below it, the higher note above. The medallion and the line of the tune show the note that leads |
| the beat | a dash, three cells wide, below whatever starts on a beat: black under the line of the tune, and in the other two looks paper-coloured in the ground below. It is drawn only where the sounds keep time |
| the tune | the line under the medallions: within a phrase the highest note is on its top row and the lowest on its bottom row, and it steps where the note changes |
| sound with no note in it | a medallion with a black middle. Its sign says how high the sound lies: two bars for low, a star for in between, a hash for high. Whether it is short or goes on is seen from its beads, and it is named for both: a thump or a rumble, a clap or a breath, a snap or a hiss. A snap has a sign of its own: four corners with a star of paper between them. It has a ring and no points |
| silence | an empty place as wide as a bead, so the picture keeps time |
| a pause of three quarters of a second | the frame ends; each black frame is one phrase |
| the phrase as a whole | a star opens it, as a star opens a function. The star and the rail under the top of the frame take the colours of the note heard most. The rail grows teeth with the number of different notes: dotted up to 2, small teeth up to 7, large teeth beyond |

The first version drew one tile for every eighth of a second, coloured by loudness alone, over a black line. On a real microphone nearly every tile came out green: loudness was measured against a fixed level that a quiet microphone never reached. Loudness is now judged against the sound itself, and colour belongs to the note.

**Three looks.** The line look is the one in the table above: sounds in a row on paper, the tune as a line below. The woven look draws the same sounds closer to the source charts, which are dense bands of filled ground with black outlines, stepped diagonals and mirrored halves.

- **The ground.** Inside its frame a phrase is filled: a trellis in the second colour of the note heard most, on its main colour, with a dot of the third in each opening. A phrase with no note in it has a black ground. A black line closes the rail off from the ground.
- **The paper.** Each run of sounds lies on paper with a black edge. The paper is the tune, mirrored above and below the medallions: it reaches 2 rows from the highest note of the phrase and 6 from the lowest, in the same five steps as the line below of the line look. It is tight around a sound with no note, and the star has a square of its own. Silence is ground.
- **The coloured line.** Just inside the edge runs a line in the second colour of the note: the line below of the line look, moved to the edge and doubled.
- **Stepped slopes.** The edge moves one row for each column, so a change of note is a stepped diagonal and a run ends in a blunt point. Beside the end of a run and beside a sound with no note it starts 2 rows out, so that over the ten columns of a medallion it always gets as far as its note asks.

The ribbon look is the ribbon of the 3D painting (below), laid flat. Both are drawn by the same function (`ribbon` in `sound.js`), so they cannot come apart.

- **A phrase is a ribbon.** It has no frame. It starts in a point with its star and ends in one, and it has teeth of its own along both sides, so there is nothing to choose about teeth.
- **The paper** is as wide as the sound is loud, where in the woven look it follows the tune. The star, the ground and the teeth have the colours of the first note, as in 3D, not of the note heard most.
- **Over the end of a line** the ribbon goes on. It is cut straight at the edge of the page and starts again from the other edge. The paper runs through the cut if there is sound on both sides of it, and so does the string of a note that is held; a silence is ground.
- **A line** is as high as the widest place of its phrase and one empty row, at most 32 rows.

Nothing is lost between the looks: medallions, beads and their boxes are the same, so tapping, playing and sharing work alike. A line of the woven look is 25 rows high, against 17 of the line look.

**Layout.** A phrase is laid out as a paragraph is: its pieces, in the order heard, are broken into lines, the lines are placed between the margins, and only then is anything drawn (`drawSound`). The page offers the choices a word processor would, under Layout. The first of each is what a drawing has when nothing is asked for.

| Choice | Values | What it does |
| --- | --- | --- |
| Teeth on each frame | top, all round | The toothed rail runs under the top of the frame, or along all four sides. All round, the teeth are counted from both ends of each side, so the four corners match and any odd tooth falls in the middle of a side. What is in the frame then starts 3 cells further in, the same for every phrase, so phrases with small and large teeth line up |
| Alignment | left, centred, right, justified | Where each line sits between the margins. Silence at either end of a line is not counted, as a space at the end of a line of words is not |
| Line spacing | 1, 1.5, 2 | The height of a line: 17, 26 or 34 rows. Nothing is added under the last line of a phrase |
| Space between phrases | small, medium, large | 2, 6 or 12 empty rows between one frame and the next |
| Margins | narrow, medium, wide | 0, 3 or 6 more empty cells between a frame and what is in it, on all four sides. A narrow page gives up margin before it gives up room for a medallion and a bead |

A justified line is stretched only where one sound ends and the next begins, so beads stay beside their medallion and a line of the tune stays whole across the wider space. A line with no such place, the middle of one long note, is left as it is, like a line of one long word; so is the last line of each phrase. Justified is the one choice that changes what can be read: a stretched space no longer measures silence. Every other choice moves things and leaves their meaning alone.

**Reading the sound** (`SoundReader`). The samples are looked at in windows of about 46 thousandths of a second, each a quarter of a window after the last.

- **Loudness** is the root of the mean square of the window, in decibels.
- **The note** is found with the YIN method (de Cheveigné and Kawahara, 2002): the shortest shift at which the window matches itself is one period of the note. The search runs on every second sample, between 62 and 2,500 Hz. A window that matches itself poorly at every shift has no note.
- **Noise** is sorted by how often the window crosses zero, a rough measure of where the noise lies.
- **Brightness** is measured by how much each sample differs from the next. As a frequency it is that of a plain tone that would change as much: overtones raise it. Below 700 Hz a sound is drawn dark, above 1,500 Hz bright. These two limits are a first guess, set without a real voice to try them on.

A sound that starts or stops inside a window fills only part of it. The note is then looked for in the part that sounds. If that part is too short to tell, and runs to the window's edge, the window is left out of the count: the window beside it holds more of the same sound.

The windows of an eighth of a second are put together into one slice.

- **Sound or silence.** Sound is what rises 10 decibels above the level of the room. That level is tracked as the quietest stretch heard and creeps up slowly, 4 decibels in ten seconds.
- **Which slices get a tile.** A slice gets a tile when sound fills at least half of it, measured in steps of 4 thousandths of a second. A sound of four eighths of a second therefore has four tiles wherever it falls, not four or five. A shorter sound, such as a clap, still gets one tile: in the slice that holds it, or in the second one if it lies across two.
- **Note or noise.** The slice is a note if at least half of its windows that can tell have one, and takes the middle one of their pitches. Otherwise it is noise.
- **Loudness** is kept in decibels and judged only when the picture is drawn (`levelsOf`), against the sound itself. The level that nine tenths of the slices stay under counts as loud, and the steps below it are 3, 8 and 14 decibels. So a faint microphone and a strong one give the same picture, and one bang does not make all the rest quiet.

These rules were fixed by trying made-up notes starting at every thousandth of a second: the start and end of a note are never drawn as noise, and a clap of 25 thousandths of a second is never lost.

The same reader takes the microphone's samples as they arrive and a whole recording of a voice. It gives the same slices whatever the size of the pieces the samples come in.

**In the page.** Start listening asks for the microphone, with the browser's speech filters turned off so that any sound is heard as it is. A small script on the audio thread (`listen.js`) hands the samples to the page; a browser without that takes them on the page's own thread. While listening, a strip shows the newest rows. Stop draws the whole pattern in the usual sheet, where the page width, Save image and tapping work as for code, and Layout takes the place of Style: tapping a medallion or a bead names its note, and tapping a star says how long its phrase is. A held note is one sound drawn as several pieces, so the words say which piece was tapped, "its start" or "bead 2 of 3", and the frame goes round the whole note. The first version gave a medallion and its beads the same words and a frame each, which made one note look like several different symbols with the same meaning. Two minutes is the most that is listened to in one go for a flat drawing. A sound file can be ten minutes long, and is not always read this way: see Sound files.

**Playing back** (`synth`, `wavOf`). Play makes sound again from the slices: the whole drawing, or the phrase or the one sound that was tapped. A frame on the pattern follows what is sounding.

- **Notes.** Sounds that follow each other with no silence between are sung in one breath, with no gap where the note changes. The pitch is the pitch that was heard. Inside a note it slides from slice to slice, so a wavering note wavers; to another note it moves in a twentieth of a second, as a voice does. A note is built from itself and up to seven overtones, which fall away fast for a dark sound and slowly for a bright one.
- **Loudness** is what was heard, measured against the whole sound as the picture does, so a faint recording plays as loud as a strong one. It slides from slice to slice, and the quietest is played 24 decibels below a loud sound.
- **Noise.** A sound with no note is noise of its kind, 9 decibels softer than a note as loud. A single one dies away like a tap or a clap; one that goes on is held. The first version played every noise as steady static, as strong as a note, so a thump at the start of a recording came out as a burst of static.
- **How it reaches the loudspeaker.** The samples are made in the page, 48,000 a second, wrapped as a sound file and played by the browser's own player (an audio element). The first version used Web Audio, which an iPad or iPhone set to silent mutes on its loudspeaker while still playing it into headphones; the player is not muted that way. Where the browser has it, the page also says that it is playing media (`navigator.audioSession.type = "playback"`), and hands that back before the microphone is opened. Web Audio is kept as the second way, for a browser that will not play the file. The first version also made 24,000 samples a second and let Web Audio stretch them, which it does by drawing straight lines between samples; that added a rough edge to bright notes.

Read by `SoundReader`, the played sound gives the same slices: of 2,400 made-up slices nearly every note comes back as itself and silence stays silent. A quiet noise may be too soft to be heard again.

**Sharing by link** (`packSound`, `unpackSound`). Share link packs the slices and the look and layout into letters after the `#` of the page's address. A browser does not send that part to the server, so opening a link tells GitHub nothing about the drawing. There is no sound in a link: a note takes 18 bits (which note, how loud, how bright, how sharp or flat in hundredths of a semitone), a noise 6, and a run of silence 8, six bits to a letter. A drawing with a chord in it is packed in a second form, in which each note is followed by how many other notes sound with it and six bits for each; a drawing without one is packed as before, and links made before there were chords open as they did. Ten seconds of singing is about 250 letters and two minutes fit in under 3,000, or twice that with a chord in every slice; of a longer sound a link has the first two minutes. A song has marks on its slices (see Sound files), and a drawing with such marks has a third and a fourth form, with one bit more for each slice and three where there are any. Loudness is packed as its step, and unpacks to decibels that `levelsOf` reads as the same step, so the opened drawing is the same picture cell for cell. A string that is not a whole drawing unpacks to nothing and the page says so. Once another sound is drawn the address goes back to plain `#sound`. Inside Claude the link leads to the public site.

**The taps on Start and Stop.** A finger on the glass is heard by the microphone. In a microphone recording, a sound with no note that is at most a quarter of a second long becomes silence if it begins in the first quarter second or ends in the last three slices (`withoutTaps`). A sound file keeps such sounds.

**Consonants and breaths** (`withConsonants`). A line that is sung or spoken has sounds with no note in it: an s, a sh, a t, a quick breath. One that fills most of an eighth of a second is read as a noise, and stood in the middle of the tune as a black tile named a clap. So a noise is taken as the edge of a note when all of this holds:

- it lasts one slice;
- it touches a note, with no silence between;
- it is less than 6 decibels louder than the louder of the notes it touches.

It becomes the start of the note after it or, where none follows, the end of the note before it, with that note's pitch, strength and chord. A noise of two slices or more, a noise alone in silence, and a noise that stands well over the voice are drawn as noises. This is done for the microphone and for sound files, after the reading, so the reader itself still reports what it heard.

Tried on made-up sounds only, a voice-like vowel with noise in three bands for s, sh and a breath: 60 to 150 thousandths of a second long and from 12 decibels under the voice to 6 over it, all 66 that were read as a noise ended as part of a note. Claps with a tail, as in a room, stay a noise when their strike stands 16 decibels or more over the voice, and are taken into the note at 12 or less. A short dry strike that falls inside a sung note was never read as a noise in the first place: the note fills more of the slice.

**What stays private.** Samples from the microphone are looked at and dropped: nothing is recorded, and only the notes are kept, in this browser. A sound file that is opened is kept there too. Nothing is sent. A song from a link is asked for at the site it lies on. The notes leave the page only when Share link is used, and then as the notes in the link, which goes where the person sends it. Listening stops when the page is put in the background or another way in is chosen.

**Inside Claude** a page is not given the microphone, so the Start button is not shown and the page says so. A sound file works there.

**Chords** (`notesIn`). YIN finds one period, and two or three notes together have none of their own, or a long one that belongs to none of them. So each slice is also looked at as a spectrum, where a note stands as a row of peaks: at its own frequency and at twice, three times, four times that.

- **Clean peaks only.** A steady tone makes a peak of a known width with nothing left a little to either side. A noise, even in a narrow band, makes a crowd of peaks with as much between them as on them. Only clean peaks count, and a slice is searched for a chord only if most of its sound lies in a few of them. So a noise is never given notes.
- **Which notes.** The note whose own peak and overtones gather the most is taken first and its peaks are set aside; then the next, up to three. A further note has to be at least a fifth as strong as the first.
- **Which one leads.** The medallion shows the note YIN heard, if it is one of them. If it is none of them (a pitch between two notes, or the long period they share) the note that led the slice before goes on, and otherwise the lowest leads.
- **Two slices running.** Another note counts only if it is heard in two slices in a row. Where a voice moves from one note to the next, both are in the same slice for a moment, and that is no chord. So a chord has to last through two slices, a quarter of a second, to be drawn as one.
- **Playing.** The other notes of a chord sound with the first, a little softer and plainer, and a chord is made as loud as one note of the same strength.

What it cannot tell apart, all from the same cause, that an eighth of a second is short:

- A note an octave, or an octave and a fifth, above another lies exactly on that note's overtones and is not shown as a note of its own.
- Low notes that lie close together give peaks that run into each other: two notes a tone apart below middle C, a minor third apart below about G3, and close chords of three notes below about G3. They come out as one note between them, or as a noise, as they did before chords were looked for.
- More than three notes: the three that gather most are shown.

Made-up tones were used to set this: every chord of two and three notes tried from C4 up is read exactly, whichever of its notes leads, and in 2,059 slices of single notes, played back and read again, none was given a second note. It has not been tried on a real instrument or on two voices.

**The beat** (`beatOf`). The starts of the sounds are laid around a circle once for each length a beat could have, from a quarter of a second to a second and a half; if they keep that beat they all land at one place on the circle. A beat is called only with at least six starts that land closely enough together, so sounds at random are given none (1 in 1,000 in the trial, against 98 in 100 kept for a steady beat with small slips and a sound missing now and then). Where the sounds come faster than about 150 a minute they are taken as the notes between the beats, and the beat is the one on which the longer sounds start. The page shows the beat as beats a minute beside the other counts.

**Limits.** At most three notes at a time, with the limits on chords above. Speech moves between notes quickly, so its tiles change more than a sung line's. A change shorter than an eighth of a second is not shown on its own.

### Sound files

Open a sound file takes any kind that the browser can play, and so does dropping one on the page. Of a video it takes the sound. It is drawn flat and laid in 3D at once, whichever of the two is shown, and Play plays the file itself.

**One voice or music** (`isVoice`). `SoundReader` is made for one voice in a room. It asks how often a sound repeats itself, and a band with drums does not: of ten songs it read up to 92 in 100 slices as noise. So music is read another way, and which of the two it is to be is found out from three pieces of the file, six seconds each. In a voice there is mostly one clear note at a time, and either it stops now and then or it goes from note to note without leaps. That alone is also true of a singer with an orchestra playing softly behind. So a third thing is asked: how much sounds beside the note (`besides`). All tones of a voice alone are overtones of its note, and of a singer with a band they are not. In a hall the notes before still sound, so somewhat more is allowed to whoever stops now and then. Whoever thinks otherwise can say so: the choice stands beside the name of the file.

Tried on 109 real recordings, voices and instruments alone, in rooms, with hum and noise, with instruments behind them, and songs: 98 were told rightly, and 90 before that third question was asked. Nine of the eleven others are voices that are taken for music: five in a hall or a large room, and one of short syllables in each of its four versions. Two are singers whose band is half as loud, taken for a voice alone.

**Reading music** (`music.js`). A file is there as a whole and can be gone through more than once, so each question is answered from all of it:

- **What starts, and when.** Ninety-six times a second the spectrum is put into ten bands, and what has grown in each is added up.
- **The beat.** The time after which those starts fall on themselves again is the tempo. Then the beats are laid through all of the song where the most starts lie on them, each about that far from the last (dynamic programming, after Ellis 2007), so they follow a band that hurries. Music that keeps no time has none.
- **The notes.** For each slice the peaks of two spectra, a long one for what is low and a shorter one for what is high, are given to the notes they can be overtones of. All overtones of a note are also every second one of the note an octave below, so those count for no more than the ones that only the lower note has; without that, one high note in three was read an octave too low. The tune is the way through the strongest notes that has few leaps in it (Viterbi 1967), and up to two notes that sound with it are its chord. How the band is tuned is measured first. Where there is hardly any peak it is drums alone, and that is a noise. So is what goes on for a second and a half or more with next to no peak that stays, such as the sea or applause. A drum heard for less than three slices within a tune is covered by the tune.
- **What is struck again.** A slice can have three marks: `again`, the same note is struck once more, which gives it a medallion of its own; `beat`, a beat falls here; and `opens`, a new phrase begins.
- **The parts.** A song has few pauses, and as one phrase it would be one endless strip. So a new phrase begins every 16 beats, or every 8 if they are slow, on the first beat of a bar. Which beat that is, is told by the chords, which mostly change there. Where notes, loudness and colour differ most between the 16 or 32 beats before and after, another part of the song begins, and the phrases are laid so that one starts there.
- **Loudness and brightness** are judged against the song. Songs are often made as loud as they go from end to end, so the little that is left between soft and loud is stretched.

A made-up band plays songs of which every note, beat and part is known (`test/band.mjs`): of the tune at least 85 in 100 slices are read as they were played, and in the plain case nearly all; 95 in 100 beats are found within a twentieth of a second; and every change of part opens a phrase. Ten real songs of three to five minutes, free music from Debian's games, come out as notes for 95 or more in 100 slices, but for two that are dense with noise and drums, with 77 and 89, and with phrases of seven to ten seconds. They take two to four seconds to read here.

**Playing the file** (`tape.js`). What the browser has decoded is kept in memory, 48,000 samples a second, both channels, 16 bits each: the tape. Each slice that was read from it says where: `tape` and `cue`, the number of its eighth of a second there. These go along wherever a slice goes, into a painting that was made with parts of the file, or with two files. So what is to be played is found from the slices alone: slices that follow each other on the tape are a piece of it, played as it was recorded; where the brush was up there is silence; and what the microphone heard, which has no tape, is sung from its notes. The pieces are put together as a WAV file, in the tap that asks for it, because browsers only let sound begin in a tap. That is quick, since a piece is not copied beforehand. Where two pieces meet they fade for four thousandths of a second, so that nothing clicks. A 16-bit file comes out again to the last bit; one that was packed too loud, as MP3s can be, is turned down as a whole instead of being cut off.

**A song from a link** (`link.js`). There is no server of ours in between: the browser asks the other site for the file, and gives it to the page only if that site allows it (CORS). Most do not, and then the page says so and what to do instead. It cannot say more exactly what was wrong, because the browser does not tell the page.

- **Pages of songs.** What one has at hand is the address of a page and not of a file. Three sites are understood, because they let other pages ask them what lies there: the Internet Archive, Wikimedia Commons with the Wikipedias, and GitHub. On the Internet Archive the same recording lies in several kinds of files. The best MP3 is taken, of a film the smallest file, and if there are several recordings one is chosen from a list. Wikimedia has an MP3 made from nearly every sound, and that one is taken, because older iPads do not play Ogg. Dropbox gives its files to other pages under another address than the one it shows; that is put in its place, which was not tried with a real file.
- **On the way** it says how far it is, and can be stopped. Whoever turns to something else is not called back to it.
- **It keeps its link** (`from` in `tape.js`), also on the shelf. While nobody has painted with it, that is what Share link passes on: `#song=`, the address, how it was read, and the look, of the stage or of the flat drawing with its layout. The address bar says the same.
- **Whoever follows such a link** sees the song come, and then has it over the whole window with one thing to do, as with the example (`present` in `studio.js`). If it was opened in that browser before and is still there, it is not fetched again. If the site does not give it any more, that is said, and the page is there as always.
- **What the other site learns** is what it learns of any visitor, no more. Inside Claude a page may not ask other sites, so there the box is not shown.

Playing the original file and jumping about in it would need less memory, but a player does not land on the right place to the thousandth of a second in every kind of file, and the symbols would be beside what is heard.

- **Videos** (`track.js`). A browser's decoder takes a video only as a whole, pictures and all, and a minute from a phone's camera can be 400 megabytes. But phones, cameras and most sites write MP4 or MOV files, in which a table says where each packet of the sound lies. So the page reads that table and those packets and nothing else, and puts a short head before each: that is AAC as it is sent over the radio (ADTS), a file of a megabyte or two a minute, which browsers can unpack. Of a sound that is there as it is, sample by sample, as in this page's own films where a browser writes no AAC, it makes a WAV. What was trimmed off a video at its start or its end is not taken. Only the sound is then kept in the browser. If it is of another kind, or the file is, as with WebM, the browser is given the whole file after all. M4A files longer than ten minutes, which cannot be cut anywhere like an MP3, are opened the same way.
- **How long, how large.** Ten minutes and 160 megabytes, for a video without its pictures. Unpacked, a minute takes 23 megabytes while it is decoded and half of that afterwards. How long a file is, is asked first: of one that is much longer only the first part is handed to the decoder, which most kinds allow.
- **Flat.** Tapping a symbol of a song offers to play from there on; the star of a phrase plays the phrase.
- **It is kept** (`songs.js`), so that Play still plays the file when the page is opened again. The local storage that holds the paintings has room for five megabytes, so files go into the browser's database (IndexedDB): the file as it was, packed, and beside it what was read from it. An entry on the shelf says which songs it was made with, and which of its slices are from where in them. A song has its number from what is in the file, so a file that is opened twice is there once, and one that was exported anew under the same name is another one. When a painting is brought back only what is known of its songs is fetched; the sound is unpacked when it is to be played, which takes a second or two, so that opening the page costs no memory. A browser lets sound begin only in a tap, and by then the tap is over; so a moment of silence is played in it, and after that the player may be used.
- **How many.** Every song that a painting was made with is kept as long as the painting is, and so are the five files opened last. What is no longer needed goes when the page is opened the next time: until then a deleted painting can come back, with its song.
- **If it is not there.** A browser can have no room for a file, give a page no database, or clear it. Then the painting is played from its notes, the page says so, and opening the same file once more gives it back to the painting.

### Sound in 3D

The same sound, painted into the air around the listener. It is read by the same `SoundReader` into the same slices; what is new is that every slice also has a direction, the one the eye had while it was heard. A painting is those two lists and, for each stroke, a pattern and the place it was painted from. All else is worked out from them, so a painting is small enough for a link, and opened from one it has the same shape to the last block.

| In the painting | What it says |
| --- | --- |
| where a sound lies | where the eye looked during that eighth of a second, from the place where the painter stood |
| how far away | the note: middle C lies five metres from the eye, each semitone up a stitch and a half nearer |
| how far its blocks stand out | how loud it is |
| the shape of the path | how fast the eye moved: stretched, ruffled or wound up |
| tiles, colours, ring, points, beads, chords, beats | the same as in the flat drawing |

One stitch is five centimetres, so a medallion five metres away looks about as wide as three fingers at arm's length.

**The path** (`Path` in `brush.js`). The path cannot be the line that was looked along: a medallion is nine stitches wide and needs its room, and an eye may move faster than that or hardly at all. So the brush follows the eye the way a hand draws out a ribbon.

- **Turning quickly**, the pieces lie further apart, with plain cloth or string between them.
- **Turning slowly**, there is less way than the patterns need. The rest is found in depth: the path rises and falls in waves towards the listener, higher the more there is to take up, up to about two stitches in depth for one along.
- **Holding still**, or when the brush has got well ahead of the eye, the path winds round the place that is looked at, 17 stitches from it, in five ruffles a round. Each round lies six stitches nearer than the last; after four it goes on around the outside.

It turns by at most a fourteenth of a radian a stitch, about four degrees. It starts a little way back from the first sound, because the star that opens a stroke comes before it. Nothing in it depends on what comes later, so what is laid stays where it is, and a new slice costs only its own work.

**The three patterns** (`solid.js`). A stroke is turned into blocks, a second of sound at a time.

- **Ribbon.** The flat woven look, bent along the path: paper between black edges, the trellis ground, and teeth along both sides. The paper is as wide as the sound is loud, where in the flat drawing it follows the tune: here the tune is already the distance.
- **Stitches.** The medallions and beads, every stitch a block, the middle of a medallion standing out furthest. They are tilted a little, so that their sides show.
- **Ornaments.** Solids that show a medallion from every side. A cube has the note's tile on all six faces; the ring is a cage around it, and the points stand beyond its faces and corners. A held note is a row of small solids that fill up as it gets louder. The cube is hollow, so that a gap in the tile stays a gap. It first had a solid middle in the note's second colour, which is also that of the tile's inner stitches, so a gap could be taken for a stitch: from the front, ten pairs of notes two octaves apart, such as C4 and C6, looked the same.

In stitches and ornaments a thin black thread leads from one sound to the next. It can be taken away; the coloured string along the beads of a held note stays, because it says that they are one sound. A link remembers which it was. The file for a printer has the thread either way, since it holds the pieces together.

The ribbon needed care in bends. Each row of it goes the way the path goes, taken as the mean over a stretch that is longer the further out the row lies. The cloth then fans out round a bend and falls in even pleats, where it would otherwise fold over itself at the edge. What is still too close to the middle of a bend is drawn in.

**The stage** (`stage.js`) is an A-Frame scene with components of its own: the eye, the painting, the needle, a room of chart paper, the night and the disco. A-Frame 1.8.0 is loaded from jsDelivr the first time something is drawn in 3D, and the browser checks that the file is the one that was tested. For flat drawings it is not loaded.

- **The eye.** On a phone or tablet the view follows the sensors of the device, whichever way it is held. An iPad or iPhone asks the person first, and only in a tap, so it is asked on Paint in 3D and on Step inside, and, for somebody who followed a link to the example, on the button that starts a painting. For the picture to stand upright the page has to know how it is shown turned on the device, and browsers say that in ways that do not agree: Safari counts the angle of an iPad's screen from landscape, while the iPad's sensors count from portrait. So two values are compared, and where they differ or one is missing, gravity says which side is up. Without sensors, or if they are refused, a finger turns the view. With a mouse, dragging turns it, and a click hands the mouse over so that it steers without being held. The arrow keys work too. In a headset the view is that of the head.
- **Moving.** Two fingers take the painter through the space, along the middle of the view: brought twice as far apart, they go two metres forward, so that one wide pinch reaches a pattern five metres away, and brought together again they go back. How far they go does not depend on what lies ahead, so one can come close to a pattern and also pass through it. A hand is never quite still, so the fingers have to move ten pixels before they count, and while there are two they do not turn the view. Of more than two the last two count, because a thumb that holds the tablet may lie on the glass. The mouse wheel, a pinch on a trackpad and the plus and minus keys do the same. The painter can go nearly 13 metres from the start each way; the room is large enough for what is painted from there.
- **One symbol.** A tap or a click on a star, a medallion, a chord or a bead takes hold of it. The view does not turn towards it, since on a tablet the view can only point where the tablet does. It is moved instead, until the symbol lies in the middle and is about half as high as the view. From then on the eye is always as far behind the middle of the view as the symbol is ahead, so whatever turns the view, tablet, finger, mouse or arrow keys, takes it round the symbol. The rest of the painting steps back in colour, and what stands between the eye and the symbol is cut away, or its neighbours on the string would hide it from the side. A pinch, the wheel and the plus and minus keys let go and move on from there; a tap beside it and Escape let go as well. With a mouse the click also hands the mouse over, so that moving it is enough. What was tapped is found without looking at blocks: each symbol counts as a ball round its middle, because many have gaps to tap through, and a near miss is a hit, because a finger is wide.
- **From outside** the camera goes round the painting, near enough to fill the view from every side. The same fingers and wheel bring it nearer. A tap on a symbol goes in to it.
- **The needle** is the ring in the middle of the view. It grows with the sound and has the colour of the note, and a thread runs from it to the last stitch.
- **In the page** the stage stands still while it is out of sight.

**The starry night** (`night.js`) is the other background. The blocks are the same; only their material and what is around them change.

- **The inks.** Red, yellow, green and orange keep their hues, because they say which note it is, and become light. Black would be lost against the sky and paper would outshine everything, so black turns a pale blue, and paper nearly dark. The thin thread between the sounds then looks like the lines of a constellation.
- **Glowing.** A block shines by itself, a little more on its upper sides, or its shape would be lost. The light that spills over is what is seen, drawn once more in a picture 320 points high, blurred to two widths and laid over the view. Its cost does not grow with the screen. There is less of it on the blocks themselves, where it would wash the colours out.
- **Phosphorescence.** What has just been heard, while painting or playing, shines almost three times as bright and fades within a few seconds to its steady glow.
- **The sky** has 6,400 stars, thicker towards a Milky Way, and is endlessly far away. The largest are small crosses of five squares by five. Faint dust hangs in the room, because without the chart paper nothing would show that one moves.
- **In a headset** there is the sky and the glowing wool, but no light that spills over. Someone who asks their device for less motion gets stars that do not twinkle and sounds that do not flare up.

By day the stage looks as it did before there was a night: the views compared differed by at most 3 of 255 in all but 4 of 2.8 million points.

**The disco** (`disco.js`) can be turned on in the room of chart paper and under the stars. Every star, medallion, chord and bead then turns, pulses and sends out light.

- **Nothing is built again for it.** Each corner of a block knows which symbol of which slice it belongs to, and a small table on the graphics chip says where that symbol has its middle and what it turns round. One material does the turning, and the light is worked out from the same table. So the disco can be turned on and off at any moment, and at either end the symbols stand where they stood without it.
- **Turning.** On the ribbon and in stitches a symbol turns like a record, in ornaments like a carousel, a quarter turn in two beats, and a bead in one. It lingers where its stitches are upright, which is on the beat. Neighbours turn against each other. On the ribbon a symbol rises a stitch above the cloth to turn, and the place it leaves is paper.
- **The rhythm** is that of the painting. If a steady beat was found in it, the disco keeps that; otherwise it has 107 beats a minute. Each symbol pulses at its own place in the rhythm: two notes sung a beat apart pulse together, one between them pulses between, and along a held note the pulse runs from bead to bead. Played back, a symbol pulses as it is heard.
- **The light.** Beams leave each symbol and slowly turn, as many of each colour as its share of the stitches: a medallion of ten orange stitches and five green ones sends out twice as many orange beams as green ones. The louder the sound, the more beams, and the further they reach. With every beat light runs out along them. They are drawn in the small picture of the night's glow, so they too cost the same on every screen, and they die away where they meet a block, or come close to the eye.
- **On the walls.** Under the stars the light is lost in the sky. In the room the lamps go down, and each star, medallion and chord throws its own pattern on the chart paper, upright, a square of the chart for each stitch. A picture has one of the blocks of ten by ten squares to itself, stays for two beats and fades; the next one is where the light points by then. While a painting is played, the pattern of a note appears on a wall as the note sounds.
- **The rug** is the dance floor: rings of the four colours that move out by one with every beat.
- **Less motion.** For someone who asks their device for less motion there is the light, and everything stands still. The page says so, or it would look broken.

Flashing light can bring on a seizure, so how often it flashes was counted. The web's rules for safe pages (WCAG 2.3.1) allow no more than three flashes a second over more than a quarter of any ten degrees of the view. Nothing in the disco pulses more than twice a second: where the beat is faster, every second one is left out. Light swells and fades and is never switched. The first version kept to the rule but came near its limit, because a beam pulsed while a wave of light also ran along it, so that one place could brighten twice in a beat. Now each place brightens once. The worst case was made up for it: 144 notes a minute, all on the beat, drawn at 30 pictures a second, in 22 views of the three patterns by day and night, from inside, from outside, close to one symbol and while it is played. Seen in squares of 8 by 8 points, light flashed at most three times a second, and red light more often than that in at most 3.3% of any such field. Point by point, where the edges of turning blocks count too, it was at most 6.4% for light and 17.9% for red.

Without the disco nothing has changed: twelve views, by day and by night, differed from those of the version before by at most 1 of 255.

**Live music** (`live.js`). The disco can go by the music in the room instead of the painting's own rhythm. The microphone listens, all symbols fall into step, and each one shines, grows and sends its beams further while its own note sounds.

- **The beat** is found in three steps. Some ninety times a second the sound is put into ten bands, and what has grown in each since a moment ago is added up; a drum, a plucked string and a new chord all make a peak. Twice a second the last seven seconds of these peaks are laid over themselves, moved by every tempo from 56 to 200 beats a minute, and the one that fits best, also over two, three and four beats, is the tempo. A comb with teeth so far apart then finds where the beats fall. So the next beats are known before they are played, and the light is on time although listening takes a while. The first beat is found after two and a half seconds. After more than a second of quiet the beat is forgotten, and the next song has its own. A device can lose a few samples now and then; the time of the music is therefore judged by what came in the last seconds, or the light would run ahead of it and stay there.
- **The notes** are the peaks of a longer spectrum, twelve times a second, by name, whatever the octave. Only narrow peaks count: a held tone makes one, a drum or a hiss makes a broad one. A symbol has the note it was painted with, a star the first note of its stroke, and a motif of a program the note of its colours. What has no note shines with what is struck high up, such as a cymbal.
- **Not too fast.** Above 132 beats a minute only every second beat is taken, and a note that has begun to shine does not begin again for about half a second. The flashes were counted as described above, with a made-up song of 131 beats a minute that has a new chord on every beat, in 16 views of a painting and of a program. In squares of 8 by 8 points light flashed more often than three times a second in at most 0.3% of any field of ten degrees, and red light in at most 5.4%; point by point it was at most 22.8% and 18.1%. The first version pulsed up to 2.6 times a second and came to 14.9% in squares, so it was made slower, and the wave of light along the beams weaker.
- **What was tried.** Seventeen made-up songs with drums, bass and chords and a small room around them, from 70 to 174 beats a minute, among them waltzes, a piano without drums, a noisy place, and one that gets faster: the tempo was right in all of them, or for the fastest half of it, and at least 96% of the pulses fell within 60 thousandths of a second of a beat. Of the three notes that shone most, 75 to 95% were in the chord that was sounding, where chance gives 25%. Real music in a real room was not tried.
- **Nothing is kept.** Samples are looked at and dropped. Listening ends when the button is pressed again, with the disco, with Play, when the stage is closed or scrolled out of sight, and when the page is put away. An iPad or iPhone may pause its own music while a page listens, so the music has to come from somewhere else. For someone who asks their device for less motion the symbols shine and nothing moves.

**Painting** (`studio.js`, `painting.js`). The brush goes by one of two things. By the sound: whatever is heard is laid, and a pause of three quarters of a second ends a stroke, as it ends a phrase in the flat drawing. Or by a press, of a finger, the mouse button, the space bar or a headset's trigger: what sounds while it is held for at least half of a slice is laid, and letting go ends the stroke. Silence before the first sound is not kept, and a rest between strokes is cut to a second and a half. The taps on Start and Stop and the consonants of a sung line are treated as in the flat drawing. A noise that has just been heard waits for the next slice, which says whether it was the start of a note.

A stroke is painted from one place. Its path is worked out around the painter, and one who walked while it is laid would pull it apart. So the brush is up while the painter moves, by whatever they paint, and the next stroke is laid around the new place. To the stroke it makes no difference where that is: it is laid as if from the start and then set down there. Played from inside, the view goes to where each stroke was painted from.

**What is kept** (`shelf.js`). Every painting is kept in the browser's local storage without being asked: the letters of its link, when it was painted, how long it is, and a picture of 288 by 216 points, some 15,000 letters in all. That happens with every stroke that is finished, also while painting goes on, so if the browser gives up the page, as tablets do when memory is short, no more than the last stroke is lost. When the page is opened again, the painting that was on the stage is there.

- **One painting, one place.** More strokes go to the same place, and so does another look: by night, in stitches, in the disco. But Undo never makes a painting smaller than it was when it was opened. If somebody takes back more than they painted since, what is left gets a place of its own, because there is no way to redo a stroke.
- **Clear can be undone.** Clear empties the stage and nothing else. Undo on an empty stage brings back what was there, on the open stage and in the page. One that is deleted from the strip can be brought back as well, until something else is opened or painted.
- **What was sung to be drawn flat** is kept the same way, with a picture of the drawing. In 3D it is laid around the listener, like any sound that nobody painted. So is a sound file (see Sound files). A painting opened from a link is not kept unless somebody paints on.
- **When there is no more room** the oldest pictures are given up first: a painting opens without one, and a new one is made. No painting is ever given up for another; the page says that there is no room.
- **It is not for good.** A browser can throw away what a page keeps. Safari does so with pages that nobody has visited for some time. So the page says that a Share link is what keeps a painting, and that everything is in this one browser. Where a page is given no storage at all the strip lasts until it is closed, and says that too.

**The example** (`example.js`) is on the stage when somebody is here for the first time, because an empty room does not show what this is about, and Open the example, beside the button for sound files, brings it back for anybody who has no file at hand. It is a song: *Shchedryk*, the Ukrainian New Year's song by Mykola Leontovych that is known as *Carol of the Bells*, 47 seconds of it.

- **Why this one.** Four notes go through all of it, over and over. The recording is made for the page (`tools/shchedryk.mjs`): a bar is ten slices long, and the four notes get three, two, two and three of them, so they stand in the same places in every bar, and on a page 80 cells wide each bar is a row like the one above it. In the key it is played in, their colours are green, yellow and red. It goes through Leontovych's choir setting once, from bells alone to a small orchestra and back: four phrases of eight bars, which the page finds by itself, and a close.
- **Drawn at once, fetched later.** The page treats it like a file that somebody opened, but it does not read it: what it would read, its notes, chords and beat, is written down beside it (`shchedryk.js`, 1,600 letters, as in a link), and the tests compare the two. The recording, a megabyte, is fetched from the site when somebody plays it, and once. If that fails its notes are played, the page says so, and the next tap tries again.
- **How it hangs.** Each stroke has a pattern of its own: ornaments, stitches, the ribbon where it is loudest, and back. It winds upwards round the listener in rings that are narrower at the bottom and at the top (`climb` in `brush.js`), so from outside it looks like a bauble for a Christmas tree.

One tap steps in and plays it, and it can be painted with, like any song. A painting made with it finds the recording again another day. It brings the night and the disco along and takes them away again: the look that was chosen here comes back when the example goes. It makes room for the first stroke; if nothing was heard, it comes back. It is not kept.

**A link to the example.** A song that is good to show has to be easy to pass on. So this one has an address of its own, `carol.html`, and that is what Share link gives while the example is there, in place of its notes in letters. The address bar says the same once the song was opened or played on purpose, and goes back to the page's own when something else is opened or painted.

- **One thing to do.** Whoever follows the link sees the bauble over the whole window and one big button, Play (`present` in `studio.js`). Below it is Share link, and in the corner the way to the page. Nothing plays before that tap, because browsers do not let a page make a sound by itself. The recording is fetched meanwhile, so that it begins at once.
- **Nobody is asked anything.** An iPad or iPhone would ask whether the page may feel the device turn. While a song plays the view is taken along anyway, so that question waits until somebody paints.
- **What was there stays.** The painting that somebody had on the stage is on it again when they open the page the usual way.
- **Flat.** `carol.html#carol=woven` opens the flat drawing in that look, with Play in view. So does a browser that cannot draw in 3D, whatever the link says.
- **One page under two names.** `carol.html` is made with the served copy (see Loading). It is `index.html` with another title, description and picture in its head, because messengers show a link by these and never run a script. In `site/`, which is served as it is while somebody works on it, and in every copy, `#carol` does the same. Inside Claude the link leads to the public site.

**Playing** goes through the painting once and lets it grow as it was painted. In the disco the music would stop while the lights go on, so there it plays round after round until it is stopped or the disco is turned off; then it ends with the round. A round ends at the bar line after the last sound, a bar being four beats, so the next one comes in on the beat; without a beat it ends at least three quarters of a second after the last sound. From the second round on all of the painting is there, and the light runs through it. A browser's player can leave a small gap where it starts a sound again, so a minute of rounds is in the sound it is given. The view goes along with the brush until somebody turns it or walks; from then on it is theirs. If the view goes round a symbol, Play begins there.

Two fingers on the glass are also heard by the microphone. The page knows when a finger comes down, on the view or on a button. A sound with no note in that moment, at most a quarter of a second long, is taken for the finger and left out, wherever in the painting it is; beside a note it becomes more of that note. The first finger of a pinch is no press of the brush either, if the second follows within four tenths of a second.

The time of a slice has to be right for it to land where the eye was. Pieces of sound reach the page late by differing amounts, but never early, so of all the pieces the one that came soonest after it was heard sets the clock.

A sound file can be painted with as it plays; if that is stopped, it goes on from there the next time. A sound nobody has painted, from a file or a flat drawing, is laid in a wave around the place where the listener would stand.

**A song in 3D.** Five times round, a minute or so, and there is no room left around one place. So a longer song goes on around a place next to it, as far off as the painter can go, and then around the next, nine places in all, in a square (`wander`). When it plays, the view travels there, a moment before the first note does; in a headset, where being moved makes people sick, one is there at once. A painting can be ten minutes long, but the stage shows 960 slices of it, two minutes, at a time: those that were heard in the last minute and a half and those of the next half minute. That is as many as the table of the disco has room for, and about as much as a tablet can draw. Parts come and go eight slices at a time while it plays (`near`, `putUp` in `studio.js`). A slider goes to any place in the song. Stop keeps the place, and Play goes on from there.

While a sung painting plays, a tablet that feels itself turn is not turned by the page: whoever holds it turns it. Round and round for minutes, nobody does that. So with a song that nobody has painted the view is taken along however the tablet is held, sideways and up and down, and whoever turns it looks to the side of what is heard. When the song stops, the view comes back to as high as the tablet looks.

A new phrase of a song can begin without a rest. When somebody paints with it, the eye is then still where the last stroke ends. So the star of the next stroke lies where the eye is, and not a little before that, as it does after a rest.

**The beat of a song** (`KnownMusic` in `live.js`). In the disco a sung painting pulses at the places its notes have in the rhythm. A song has a beat that is known to a hundredth of a second, so there all symbols pulse on it together, as with live music, and each shines when it is heard. Of a beat faster than 2.2 a second every second one is taken. If somebody jumps to another place in the song, the light catches up without a leap. Played over and over, the song comes in again where its next beat would be the first one.

**A painting as a link** (`packPainting`). As for a flat drawing, with the pattern of each stroke, the direction it starts in, and for each slice how far the eye moved since the last. Directions are kept to half a degree. Whether it is seen by night or in the disco is in it, and if the painter walked, the place of each stroke, to a stitch; a painting made from the start has the same letters as before that was possible. A minute comes to about 2,300 letters, and more with chords.

**3D files** (`model.js`), written in the page:

- **GLB**, glTF 2.0 in one file: the painting in its six inks, as large as it was around the listener.
- **STL**, for a printer: one millimetre for each stitch, without colours. The blocks reach into each other, the ribbon is a slab one stitch thick, the cube of an ornament has a solid middle, and what floats around it is held by rods, so that a stroke is closed all round and in one piece. Strokes that do not touch are separate pieces.

**What was tried.** The turning of a tablet was tried with made-up angles, worked out from the web's definition of them apart from the page's own code: held upright and on either side, the view goes where it points to within a degree and a half. A tune played into a made-up microphone while the tablet turned was laid, on average, within three hundredths of a degree a slice of the speed it turned at. The headset was an emulator, and GLB files were read without a complaint by the Khronos validator. On a real iPad Pro the first version drew the world turned by a quarter, because of the screen's angle described above; what Safari says on an iPad, held each of four ways, is now part of the walk-through, and on the iPad the view goes the right way. Pinches were tried with made-up fingers on the made-up tablet: they go as far as they should, and what is painted before and after lies around its own place. On the iPad they work well. How fast the night and the disco are drawn was not measured on a real device: the drawing here was done without a graphics card, where the night took about twice as long as the day, and the disco 15 to 20% longer than the night. Not tried: a real iPhone, Android device or headset, and a real print.

### Code in 3D

The flat pattern taken off the page and hung in the air around whoever looks at it: a garland (`strand.js`). It hangs on the stage described above, in the same three patterns, by day, by night and in the disco. It is made from the statements and motifs of Code detail (`strandsOf` in `pattern.js`), so a motif means the same in both.

| In the garland | What it says |
| --- | --- |
| a strand | one function: it opens with the star, with a dot for each parameter. Code outside any function is a plain strip with a dotted edge |
| from left to right | the order in which the code is read |
| a wreath | a loop |
| nearer to the eye | inside another block, five stitches for every block |
| lines along a ribbon; gates and coloured string in the other patterns | the frames of the flat drawing, in the same colours |
| how far the stitches stand out | how much there is in the statement: fewer than 5 syntax nodes, fewer than 10, fewer than 20, or more |
| on black, or in a black cage | a run of statements that occurs more than once |
| ground and teeth | the colours of the function's name; the methods of a class share a ground in the colours of the class |

**Wreaths.** In a loop reading does not go on to the right, it starts again; so of all blocks a loop is the one that is round. The ring stands on the strand above the sign of the loop and is read clockwise from the bottom, where it is held. A loop inside the loop is a smaller wreath on the outside of the first. A ring is as small as its motifs, its frames and the wreaths on it allow, and the strand makes room, so that no wreath lies on another or on a motif. No more than two stand on each other. A loop that is deeper, or that would need more than 288 stitches around, stays in line in a red frame like the other blocks.

**Where it hangs.** A short program hangs 4.6 metres from the eye, a long one up to 12, so that the whole is about as high as it is wide. It begins to the left, a little below the eye. What does not fit in one round hangs below it in the next, as high as there is room for under what is above, and never steeper than one in six. The cloth leans back to face the eye; seen at that slant two rounds need more height between them, and get it.

**Its end.** The room holds a garland 18.3 metres high, and the disco's table has places for 960 signs. A program with 260 statements and 16 wreaths hangs there whole. A longer one is cut at the end; the page says how many statements hang there, and a jump to a function beyond the cut hangs the garland up again from that function on.

**One stage for two things.** A motif has a number where a painting has the number of a slice. So the material, the table of the disco, the tap on a symbol and the 3D files need not know which of the two they are given. In the disco the pulse runs through the program in the order it is read. Each side has a look of its own, and finds it again when the page turns back to it; while a program is shown the painting waits.

**In ornaments** a motif has to be readable from every side, and those of code are not as even as a medallion. One that looks the same from all four sides is there three times, crossed; one that is only even from left to right, or only from top to bottom, twice, sharing the line that it is even about. The black outline of a motif is left out where there is enough colour without it, because from the side it would hide the colour.

**On the page.** Flat or In 3D is chosen above the pattern. The jump list goes with it: it steps inside and stands before the function, with what follows to the right. A tap on a motif goes round it and shows its line, and a second tap looks inside it. While somebody types, the garland is hung up again after every change and is seen from the same side as before.

**Looking inside** (`unfold.js`, `enter` in `studio.js`). A motif that is held can be opened, and its statement then hangs there in place of the program. The parts and the tiles are the ones described under Looking inside a motif: a tile for every character, a square for every whole number. What the picture on paper says with lines, the air says in its own way:

| On paper | In the air |
| --- | --- |
| tiles from left to right, row by row | the same, on ribbons or on strings that hang one below the other like the lines of a page |
| the line under the tiles of a part | the same line, on the cloth or below the string |
| a line below for every bracket | what is in brackets comes nearer, four stitches for each bracket inside a bracket, fourteen at the most; on a ribbon with a frame round it, on a string with a bar where it begins and ends and in its colour in between. The colours are those on paper: black, red, green, orange |
| nothing | ground and teeth have the colours of the motif |

In ornaments a tile is a letter block, a hollow cube with the tile on all six sides, as the cube of a note is.

The rows are lines like the strands of a garland, only with other pieces on them, so the cloth, the blocks, the disco, the tap and the 3D files take them as they are. They are made to fit the view of whoever opens the motif: of a few widths the page takes the one that lets the tiles look largest, between the words at the top of the view and the buttons at its foot. It breaks the rows as a book does. Names and words stay whole where they fit into a row, no row begins with a comma or a bracket that closes, and none ends with one that opens. The page hangs where the view is turned to, 2.6 to 13 metres away and slightly hollow; for a page that would have to be further away to be seen whole, one stands behind the start. There is room for 960 tiles, and the page says so when a statement has more.

The program is put out of sight as it is and need not be built again: going back leads to the same motif, held as it was. The statement unrolls from left to right within a second and a half while the view draws back from it. With less motion asked for, it is simply there. In a headset, where there are no buttons, the trigger opens the motif straight ahead, and the trigger or the grip leads back out.

**What was tried.** 164 files, those of this site and of Python's library, were hung up: none failed, and each of their 5,938 functions and classes was reached by the list. The largest garland of ribbon is 1.7 million triangles, four tenths more than the longest painting. As for the disco, how fast that is drawn was not measured on a real device.

### Hear your code

Play makes music of a program (`tune.js`), flat and in 3D. A name's colours are the colours of a note in Sound to draw, so every program has a tune already; it only has to be read.

| In the tune | What it says |
| --- | --- |
| which note | the colours of the motif, one of twelve. The same name is the same note wherever it stands; a statement without a name is an E |
| an octave higher, two at the most | inside another block |
| which instrument | the motif: a square is struck wood, a ring or a cross a bell, a diamond, a spiral or a T-mark a plucked string. A tooth and an X ring twice as long, with the octave below |
| a gong at the start of a bar, and ticks after it | a function, and its parameters, up to three |
| how loud | how much there is in the statement |
| it comes round twice, each round on a beat | a loop. One with more than 24 signs in it is played once |
| doubled an octave lower | a run of statements that occurs more than once |
| a breath | a comment |
| a short high bell | an import |
| more drums | one block deeper |

Time is counted as in Sound to draw, in eighths of a second, four to a beat and two beats to a bar. Two statements fill a beat.

**What is not in the code.** Twelve colour pairs in the order of the statements make a tune, but not always a pleasant one. So chords lie under it (`harmonyOf`), one for each bar: of eleven kinds of chord on twelve roots the one is taken that has most of what is played in that bar in it, that leans to the note of the function's name, and that follows well on the one before. In the files that were tried 85 to 95% of the notes lie in their chord. The page's reading guide says that the chords, the bass and the drums are not code.

**The band** (`band.js`) gives samples and touches no loudspeaker. Each voice is a handful of tones that ring and die away; under it are the held chords, a bass and drums, and around all of it a little echo. So the sound is made in one go, half a second for two and a half minutes, goes through the same player as Sound to draw, is heard on a silent iPad, and is the same every time. The page's own listener, given the tune without the band, hears the right note for nine out of ten.

**On the page.** On the flat drawing a frame goes from motif to motif, the page goes along until somebody scrolls, and the bar at the bottom says which function is heard, with a Stop. In 3D a motif swells and shines as it is heard, and from inside the view goes along until somebody turns it. In the disco it goes on round after round, with the pulse of each motif at its own place in the tune. A tapped motif offers to play from there, from the start of its bar. At most five minutes are played; what comes later is reached by a tap further down.

### Saving a picture

The picture on screen is about 1,200 pixels wide whatever the page width, which is 10 to 30 pixels a cell and as few as 6 for a long file. That is too coarse to zoom into, so saving draws the pattern again (`saveParts` in `pattern.js`).

- **Cell size.** 40 pixels where the whole pattern then fits in one image, less for a longer pattern, and never under 16. At 16 a motif of nine cells is 144 pixels across.
- **One image's limits.** 36 million pixels and 30,000 on its longest side. The PNG file itself stays small, a few hundred kilobytes, because the picture is flat colour; the limits are for the device that has to open it.
- **Long patterns.** A pattern that would need cells under 16 pixels is saved as several images at 16, in even shares. Each cut is made in an empty row between two panels where there is one near, and otherwise between two rows of motifs, so no motif is cut through. Each image ends with its own closing grid line.
- **The donation request.** Save opens a box that asks for a donation and links to the maker's Ko-fi page, and below that offers the picture. The site has no server, so it cannot know whether a donation was made; the save buttons are there from the start and work either way. The box says how large the picture is. In a browser without `CompressionStream` the picture goes through a canvas, and the limits are lower.
- **Inside Claude** the picture is handed to the host to save, and the Ko-fi link is a plain link that the viewer opens outside the page.

### Films

The Save box makes a film with sound of what Play plays (`filmbox.js`): what is on the stage, in its present look, or the flat drawing. The sound of a file is in it as it is, left and right.

**Drawn, not recorded.** Recording what is on the screen would drop pictures on every device that is busy enough with showing them. So a film is made one picture at a time (`film.js`). It has a reel: how many pictures there are, the whole sound as samples, and a function that draws any picture. Each picture goes to the browser's own encoder (WebCodecs) as soon as it is drawn, and the next one waits for it. A slow device takes longer, and the film is the same. The box says how much is done and how long the rest will take, shows a picture of it now and then, and keeps the screen on.

**The stage as a reel** (`reel` in `studio.js`, `filming` in `stage.js`). Everything that moves on the stage asks one clock what time it is (`clock.js`). For a film that clock is held, and goes on by a thirtieth of a second for each picture. The rest is the Play of the page, only with a silent player that tells the film's time: so what a film shows is what Play shows. The canvas is not seen meanwhile, because at the speed of the making the disco would flicker. Afterwards the size, the view and the beat are what they were. From inside, the view is where the first sound is when the film begins, and goes along. From outside, it is seen from the side and as near as it is seen when the film is made. A film of a painting opens with all of it, which then gives way to the empty room it grows in. In the disco the film goes round a whole number of times, so that it ends where a round ends.

**The flat drawing as a reel** (`scroll.js`). The pattern goes past, a yellow frame goes from motif to motif, and the motif that is heard swells for a moment. The view has to have what is heard in it without rushing after it. While the tune goes down the sheet at a walking pace, the view glides: its way is worked out beforehand, like a thread that is pulled tight between the places it has to pass. Where the tune goes far back, as at the end of a long loop, one view gives way to another, like a page that is turned. If most of the tune is too fast to glide after, the whole film goes page by page, and each page stands still. A page stays for at least nine tenths of a second, so something that is heard only for a moment and far off is not gone after. Of five programs in three styles and four sizes, what is heard was in view for 95% of the time at the worst, and in most of them for more than 99%.

**The file** (`mp4.js`) is written by the page itself: H.264 pictures, or VP9 where a browser has no H.264, 30 a second, full HD in three shapes, with AAC or Opus for the sound, whichever the browser has. The front of the file comes first, so it plays before all of it is loaded. Where a browser can pack pictures and no sound, as Safari before version 26, the sound goes in as it is and the file is a MOV, which Apple's programs and most others take as well.

**What encoders do wrong.** Faults that are known are gone round, and the film is looked over before it is offered:

- The setup of the pictures (`avcC`) can come out broken. It is checked, and if it makes no sense the film is made again with the setup taken from the pictures themselves.
- Some versions of Safari take the first picture of a canvas over and over. So the finished film is played, unseen, and compared at three places with what was drawn there. If it does not match, it is made again with the points of each picture handed over one by one. A picture is only believed if the browser says which one it is, because some say too early that they have got there. And no film is thrown away: if the second one does not match either, the box says to look at it before saving it.
- The setup of AAC comes out wrongly wrapped in Safari 26, so it is written here. AAC also begins with a run-up of silence whose length nobody tells: the page decodes the first loud place again and measures it, so the sound is in step to a sample or two. If what was put in is not found there, the next way of packing is taken.
- How long a packet of sound lasts is read from the packet. WebKit on Linux says it lasts as long as what was put in, which is wrong by a factor of twenty.
- Pictures may come out late, in another order, or not at all. The tables are written from the times that the pictures carry.

**Inside Claude** a file is handed over to be saved, and a MOV made here is refused. Without an encoder for the sound the box therefore leads to the page itself.

### A chart to stitch

The save box also offers the pattern as a chart (`chart.js`): a PDF, written by the page itself with no library, since a chart is only squares, lines and a little text.

- **The key page.** The size in stitches, the finished size on 14, 16 and 18 count cloth, each colour with its sign, a DMC thread close to it and the number of stitches of it, and the whole pattern small with the outline of each chart page on it.
- **The chart pages.** Every cell is a square with a sign for its colour, so the chart can be followed in black and white too. A heavier line runs every ten squares and the squares are numbered every ten, as on a bought chart. A pattern up to 84 squares wide goes across one page; a wider one is cut into strips of equal width. Pages are cut on a multiple of ten rows.
- **Thread colours** are the DMC shades judged closest to the five inks. They were picked without thread in hand and have not been checked against a real shade card, which the key page says too. They are a starting point.
- **Size.** A chart of more than 150 pages is not offered; the picture can still be saved.

### Repeated code

The share of motifs that sit in a run of four statements which occurs more than once. A run stays inside one block: block headers, frame edges and the end of a function end it; comments do not. The measure is the same in every style.

## From GitHub

`github.js` reads public code in the browser, with no server and no sign-in.

- **Links.** A repository, a folder in it (`/tree/…`), a file (`/blob/…`), a raw link, or the short form `owner/repository`.
- **Listing.** One request to GitHub's API (`git/trees/HEAD?recursive=1`) lists every file. Without signing in, GitHub allows 60 such requests an hour from one network address; when they are used up the page says when to come back.
- **Files.** Each file's text comes from `raw.githubusercontent.com`, which does not count against that limit. A file is fetched when its card scrolls into view, four at a time. A file over 400 kB is fetched only when tapped.
- **What is shown.** Files ending in `.py`, `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts` and `.tsx`, in path order, 48 at a time. Installed or built code (`node_modules`, `vendor`, `dist`, `build`, virtual environments, `.min.js`, `.d.ts`) is left out and can be switched on.
- **Thumbnails** (`thumb.js`). The whole of each file's pattern at 40 cells wide, in the chosen style, fitted into 140 by 240 pixels. The pattern is cut into columns that stand side by side, like the pages of a chart book. A short file is drawn at 3, 2 or 1 pixels a cell. A long one is shrunk, several cells to a pixel, down to one sixth; each pixel takes the commonest ink of its block. Only a file too long even for that is cut off, and its card says how much is shown. A thumbnail is kept once drawn, so sorting and filtering do not fetch or draw again.
- **Order and filter.** By folder (path order) or largest first (by size in bytes, which GitHub's listing gives without fetching). The filter matches any part of the path.
- **Sharing.** The page's address takes `?link=` with the GitHub link, `&file=` with the open file and `&in=3d` if it is shown in 3D, and opens the same view when loaded. "Share this view" opens the phone's share sheet where there is one and otherwise copies the address. The page title names the repository and file. `tools/icons.mjs` draws the site icon and the preview picture that link cards show; the preview's address in the page's `og:image` tag is the GitHub Pages one.
- **Inside Claude** a page may not fetch from other sites, so the link box is hidden there.

## The motif editor

A program is a tree of steps (`emit.js`):

| Step | Fields | Motif |
| --- | --- | --- |
| Function | name, inputs, body | star |
| Set | name, how (`=`, `+=`, `-=`, `*=`), value | square |
| Call | what to call, values to pass | ring |
| If | condition, then, optional otherwise | diamond |
| Loop | for each, while or repeat; body | spiral |
| Break | leave the loop, or go on with its next round | dot |
| Return | optional value | tooth |
| Try | body, what to do if that fails, optional in any case; a name for the error, and a class if only errors of that class are meant | T-mark |
| Raise | what went wrong | X |
| Class | name, the class it is made from, its methods | double frame |
| Import | what to import, or only some things from it, or another name for it | sprig |
| Note | text | checker |

Structure is built by placing steps. The palette offers what makes sense in a place: Return in a function, Break in a loop, methods in a class, and functions, classes and imports only at the top level. Names are typed; values are typed or put together from pieces.

### Typed values

`expr.js` reads a small expression language and writes it back as either language. It accepts both spellings of the things that differ: `and` or `&&`, `or` or `||`, `not` or `!`, `==` or `===`, `True` or `true`, `None` or `null`, `self` or `this`, `Shelf(3)` or `new Shelf(3)`, `super().put(x)` or `super.put(x)`. It covers numbers, text, names, lists, dictionaries with quoted keys, brackets, the arithmetic and comparison operators, calls, indexing and attributes. Brackets are added where the two languages bind differently, and a comparison inside a comparison is always bracketed. A question mark is a piece that is still missing.

### Values as pieces

Below the field of a value the same value is drawn, piece by piece, with the tiles and lines of Look inside: a name in its colours, a number as its square, a text over a dotted line, a sign as itself. A tap on a piece opens what can be done there, and every choice is drawn the same way, so a value can be built without typing. The text in the field and the pieces are two views of one thing: a change to either changes the other.

- **Taking apart** (`piecesOf` in `pieces.js`). The words and signs of the value, each with its role: a value, a sign between two values, a part after a dot, a bracket and which one closes it, a key, a comma. What stops too early is given a hole where a value is missing, so `price * (2 +` is five pieces, a hole and a closing bracket.
- **Putting together.** Each change is a function from pieces to a new text and the piece to go on with, which is the next hole if there is one: put something in a place, go on with a sign, hang a part, a place or a call on a value, one more in a list, brackets, not and minus, take away. A sign goes after the whole value that a piece belongs to. A hole is taken away with the sign or comma beside it. Whatever is done, what comes out can be read; the tests try 40,000 changes in random order.
- **What stays.** If something hangs on the piece that is replaced, it stays where that makes sense: `total(stock)` becomes `low(stock)`, `item["price"]` becomes `name["price"]`. A number goes in the place of all of it.
- **What is offered** (`namesFor`). The names of the program, the nearest first: of the loop or the caught error one is in, of the function, then of the whole program. What can be called comes with holes for as many values as it takes. After `self.` come the parts that the class has, and the one it is made from; after `super.` what that one does; after a name that was set to `Shelf(3)` the parts of that class; after the name of a module what the module has. Texts that name a place, as in `item["price"]`, are offered where a place is asked for.
- **Painting a number.** The square of a number can be painted: a tap on a cell gives it the next colour, and the cells that mirror it, and the number is the one whose square that is (`repaintNumber`). The digits can be tapped as well.
- **Spelling.** Only what is new has to be spelled: a new name, and the letters of a text. On a touch screen a new step therefore opens with its first piece and no keyboard; with a mouse and a keyboard its first field has the focus.

### Writing the code

- A field left empty is written as a stand-in (`todo`, `None`, `null`) so the code still runs, and so is a piece that is missing. A field that cannot be read is written as typed. Both are reported and flagged in the outline.
- An otherwise arm that holds only an If is written as `elif` or `else if`.
- In JavaScript a name is declared with `let` where it is first set. If that is inside a block, it is declared at the top of its function instead, which matches Python, where a name set anywhere in a function belongs to the whole function.
- Repeat is `for _ in range(n)` and `for (let _ = 0; _ < n; _++)`.
- Four built-ins are translated: `print` and `console.log`, `len(x)` and `x.length`, `str` and `String`, `.append` and `.push`.
- **Classes.** A method that sets a new object up is `__init__` and `constructor`. Python names `self` first among the inputs, JavaScript does not name `this`. JavaScript makes an object with `new`; the program does not have to say so. In a class made from another one the set-up has to call `super` first. If it does not, the call is added and the step is flagged. `__str__` and `toString` are the same method.
- **Errors.** `Exception` and `Error` are the same class, and a text that is raised becomes one. What an error says is `str(error)` and `error.message`. JavaScript catches every error at once, so for a try that is meant for one class the others are thrown on.
- **Imports.** Both languages have what is in Python's `math`, `json`, `random` and `time`; JavaScript has it without an import, under other names. The import is then a comment there, and `math.floor(x)`, `json.dumps(x)`, `random.choice(list)`, `random.randint(1, 6)` and `time.time()` are written in the words of each language. What else is imported is written in both languages as typed, so it works in the one that has it.

### Drawing the program

The pattern is always drawn from the Python that the program writes, through the same path as Read mode. So writing a program and then reading its Python give the same picture, and the outline can show each step's motif in the colours the pattern uses. Each written line remembers its step, and each motif remembers its line, which is how tapping a motif opens its step.

### What the page keeps

The program is kept as a draft in the browser's local storage, and with it the layout chosen for sound drawings, whether code and sounds are drawn in 3D or flat, and the look of each in 3D. Paintings, and what was sung to be drawn flat, are kept there too, each by itself (see Sound in 3D). Sound files are kept in the browser's database (see Sound files). What the microphone hears is never kept, but for its notes. Across a reload for a new version of the page, the host keeps the code box, the choices and the program.

## Loading

The page is one HTML file and a handful of scripts that import each other. They have to be from the same version: the page names what it wants from each script, and a script from an older version may not have it. Then nothing in the page's script runs.

- **Served copy.** GitHub Pages lets a browser keep a file for ten minutes, so right after an update a browser could hold the new page and an older script. `tools/stamp.mjs` makes the copy that is deployed: in it every address of one of the page's own scripts ends in `?v=` and an id made from the content of all the files. A new page therefore asks for addresses the browser has never kept. The id is also on the page's `html` tag as `data-build`. Scripts from other sites (the parsers) have their version in the address already. The copy has one page more than `site/`: `carol.html`, for the example (see A link to the example).
- **If the script does not start.** A short script that does not depend on anything checks, once the document has been read, whether the page's script reached its last line. If not, the page shows one message with a Reload button and hides everything that would not work. A module script has always run by that moment, so the check does not depend on a timer.
- **Before the script runs.** The reading guide's motifs are drawn by the script. Until then each is held at its small size; an undrawn canvas would otherwise be 300 by 150 pixels and push the guide over the pattern.

## Not yet

- Private repositories cannot be read: there is no sign-in.
- A file's pattern cannot be read back into code. The picture of one statement can be, in the tests; the page does not offer it yet.
- The editor writes what the two languages have in common. It has no functions inside functions, no lambdas, comprehensions, slices or templates, no `with` and no `async`.
