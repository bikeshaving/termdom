import {TermDOM} from "@b9g/termdom";

const term = new TermDOM();

term.attach();
const {document} = term;

const style = document.createElement("style");
style.textContent = `
  .app { padding: 1px 2ch; max-width: 76ch; }
  h2 { color: cyan; }
  p { margin: 0 0 1px; }

  figure {
    float: left;
    width: 22ch;
    margin: 0 2ch 1px 0;
    padding: 0 1ch;
    border: 1px solid;
    color: lightgreen;
  }
  figcaption { color: #888; }

  blockquote {
    float: right;
    width: 24ch;
    margin: 0 0 1px 2ch;
    padding: 0 1ch;
    border-left: 1px double;
    color: plum;
  }

  .after { clear: both; color: yellow; }

  .card {
    float: left;
    width: 16ch;
    margin: 0 1ch 1px 0;
    padding: 0 1ch;
    border: 1px solid;
    color: lightblue;
  }
  .cards::after { content: ""; display: block; clear: both; }
`;
document.head.appendChild(style);

const app = document.createElement("div");
app.className = "app";
app.innerHTML = `
  <h2>Floats</h2>
  <figure>
    <pre>  /\\_/\\
 ( o.o )
  > ^ <</pre>
    <figcaption>A float on the left</figcaption>
  </figure>
  <blockquote>Lines shorten beside a float, and run full width below it.</blockquote>
  <p>A floated box leaves the flow and moves to one side of its container.
  The lines beside it are shortened to fit the room that is left, so this
  paragraph wraps between the figure on the left and the quote on the
  right, and widens again once it is past them.</p>
  <p>A float that is too wide for what is left of a line moves down until it
  fits. Clicks and selection land on the float or the text beside it, as
  in a browser.</p>
  <p class="after">clear: both starts this paragraph below every float above it.</p>
  <div class="cards">
    <div class="card">float: left</div>
    <div class="card">fills a row</div>
    <div class="card">then wraps</div>
    <div class="card">to the next</div>
    <div class="card">when the row</div>
    <div class="card">is full</div>
  </div>
  <p>A container cleared with ::after holds its floats, so this line starts below the cards.</p>
`;
document.body.appendChild(app);
