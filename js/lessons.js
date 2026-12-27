// What the coach teaches out loud. Every step is one thing to say and one thing
// to see. test/lessons.test.mjs plays all of it through and checks the answers
// with Stockfish, so run it after changing anything here.
//
// say     what the coach says
// fen     start again from this position
// move    a move that is played as it is said
// show    arrows: "c4f7" is yours, "!f6e4" is theirs
// names   words written on squares
// ask     your turn: play one of these. The first is the one the lesson uses.
// soft    other moves may be fine too, so a wrong answer is never called bad
// right, hint   what is said after

export const GOALS = "Every opening wants the same three things. Fight for the middle. Get your pieces out. Castle.";

// One line per move in data.js: [words, arrows].
export const OPENING_TALKS = {
  italian: {
    rule: "Aim your bishop at f7, then build a strong middle.",
    say: [
      ["Pawn to e4. It takes space in the middle, and it lets your bishop and queen out.", "f1c4"],
      ["They do the same. Now you both have a pawn in the middle."],
      ["Knight to f3. It comes out, and it attacks their pawn. Getting a piece out while attacking something is the best kind of move.", "f3e5"],
      ["They bring out a knight to guard the pawn.", "!c6e5"],
      ["Bishop to c4. This is the whole point of the Italian. It looks straight at f7, and only their king guards f7.", "c4f7"],
      ["They copy you. Their bishop looks at your weak square, f2.", "!c5f2"],
      ["Pawn to c3. A small move with a big job. It gets ready to push your other middle pawn to d4.", "c3d4"],
      ["They bring out a knight, and it attacks your pawn on e4.", "!f6e4"],
      ["Pawn to d4. You hit their pawn and their bishop with one move.", "d4e5 d4c5"],
      ["They take your pawn."],
      ["You take back with the c pawn. Now you have two pawns side by side in the middle, and their bishop has to move.", "d4c5"],
      ["They check your king with the bishop.", "!b4e1"],
      ["Bishop to d2. You block the check and get a piece out at the same time.", "d2b4"],
      ["They swap bishops, and it is check again."],
      ["You take back with the knight from b1. That is one more piece out."],
      ["They hit your middle with a pawn.", "!d5e4 !d5c4"],
    ],
    plan: ["Now you know what to do next. Take their pawn, castle, and bring a rook to the open line in the middle.", "e4d5 e1g1"],
  },
  scotch: {
    rule: "Open the middle straight away, so your pieces get out fast.",
    say: [
      ["Pawn to e4. It takes space in the middle, and it lets your bishop and queen out.", "f1c4"],
      ["They do the same."],
      ["Knight to f3. It comes out, and it attacks their pawn.", "f3e5"],
      ["They guard the pawn with a knight.", "!c6e5"],
      ["Pawn to d4. This is the whole point of the Scotch. You do not wait. You open the middle now.", "d4e5"],
      ["They take your pawn."],
      ["You take back with the knight. In the middle it can jump to lots of squares.", "d4f5 d4b5 d4c6"],
      ["Their bishop comes out and attacks your knight.", "!c5d4"],
      ["Your knight steps back, and now it attacks their bishop.", "b3c5"],
      ["Their bishop moves to safety."],
      ["Your other knight comes out, and it guards your pawn on e4.", "c3e4"],
      ["They attack that pawn.", "!f6e4"],
      ["Queen to e2. It guards the pawn a second time, and it clears the way to castle on the queen side.", "e2e4"],
      ["They open a path for their other bishop.", "!c8g4"],
      ["Bishop to e3. It comes out and offers to swap with their best bishop.", "e3b6"],
      ["They castle, so their king is safe."],
    ],
    plan: ["Now castle on the queen side. Then push the pawns in front of their king.", "e1c1 g2g4"],
  },
  ruylopez: {
    rule: "Press the knight that guards their middle pawn, and castle early.",
    say: [
      ["Pawn to e4. It takes space in the middle, and it lets your bishop and queen out.", "f1b5"],
      ["They do the same."],
      ["Knight to f3. It comes out, and it attacks their pawn.", "f3e5"],
      ["They guard the pawn with a knight. Remember that knight.", "!c6e5"],
      ["Bishop to b5. This is the whole point of the Ruy Lopez. You press the knight, because it is the one guarding their pawn.", "b5c6"],
      ["They ask your bishop to take or to move.", "!a6b5"],
      ["Your bishop steps back, but it still looks at the knight.", "a4c6"],
      ["They bring out a knight and attack your pawn.", "!f6e4"],
      ["You castle. Your king is safe already. If they take your pawn, you can win it back, because your rook gets the open line.", "f1e1"],
      ["They get ready to castle too."],
      ["Rook to e1. Now your pawn on e4 is guarded.", "e1e4"],
      ["They push your bishop away.", "!b5a4"],
      ["Bishop to b3. Now it looks at f7, the weak square next to their king.", "b3f7"],
      ["They guard their middle pawn with another pawn.", "!d6e5"],
      ["Pawn to c3. It gets ready to push to d4, and it gives your bishop a safe square on c2.", "c3d4 b3c2"],
      ["They castle."],
    ],
    plan: ["Now play pawn to h3, so their bishop cannot bother your knight. Then push your pawn to d4 and take the middle.", "h2h3 d2d4"],
  },
  london: {
    rule: "Build the same safe triangle of pawns every game, with your bishop outside it.",
    say: [
      ["Pawn to d4. It takes space in the middle, and it lets your bishop out.", "c1f4"],
      ["They do the same."],
      ["Bishop to f4. It comes out first, before your own pawns shut it in. That order is the trick of the London."],
      ["They bring out a knight."],
      ["Pawn to e3. It guards your middle pawn, and it lets your other bishop out.", "e3d4 f1d3"],
      ["Look what they did. That pawn shuts in their own bishop on c8. Yours is already outside."],
      ["Knight to f3. It comes out and guards d4 as well.", "f3d4 f3e5"],
      ["They hit your middle from the side.", "!c5d4"],
      ["Pawn to c3. That is the London triangle: c3, d4 and e3. Your middle is very hard to break.", "c3d4 e3d4"],
      ["They add more pressure.", "!c6d4"],
      ["Your last knight comes out.", "d2e4"],
      ["They offer to swap bishops.", "!d6f4"],
      ["Bishop to g3. You keep it safe. If they take it, you take back with the h pawn, and your rook gets an open line.", "h2g3"],
      ["They castle."],
      ["Bishop to d3. It points at h7, right next to their king.", "d3h7"],
      ["They get ready to bring out their stuck bishop.", "!c8b7"],
    ],
    plan: ["Now put a knight on e5 and castle. Then all your pieces point at their king.", "f3e5 e1g1"],
  },
  qg: {
    rule: "Offer a side pawn, to pull their middle pawn away.",
    say: [
      ["Pawn to d4. It takes space in the middle."],
      ["They do the same."],
      ["Pawn to c4. This is the Queen's Gambit. If they take it, their pawn leaves the middle, and you can win yours back.", "c4d5"],
      ["They say no, and guard the middle with a pawn.", "!e6d5"],
      ["Knight to c3. It comes out, and it presses their middle pawn.", "c3d5"],
      ["They guard it again with a knight.", "!f6d5"],
      ["Bishop to g5. Now their knight is stuck. If it moves, you take their queen. That is called a pin.", "g5d8"],
      ["They put a bishop in between, so the knight can move again."],
      ["Pawn to e3. It guards d4, and it lets your other bishop out.", "e3d4 f1d3"],
      ["They castle."],
      ["Knight to f3. One more piece is out, and it guards the middle.", "f3d4"],
      ["They ask your bishop to move.", "!h6g5"],
      ["Bishop to h4. It moves back, but it still presses the knight.", "h4f6"],
      ["They get ready to bring out their other bishop.", "!c8b7"],
      ["Bishop to d3. It points at h7, right next to their king, and now you can castle.", "d3h7"],
      ["Their bishop comes out."],
    ],
    plan: ["Now castle, and put a rook on c1. That line will open when the pawns swap.", "e1g1 a1c1"],
  },
  sicilian: {
    rule: "Swap a side pawn for one of their middle pawns, then hit back.",
    say: [
      ["They take space in the middle."],
      ["Pawn to c5. You do not copy them. You guard d4 from the side.", "c5d4"],
      ["Their knight comes out."],
      ["Pawn to d6. It stops their pawn stepping forward, and it lets your bishop out.", "d6e5"],
      ["They push into the middle."],
      ["You take it. This is the deal in the Sicilian. You gave a side pawn and got a middle pawn."],
      ["Their knight takes back."],
      ["Knight to f6. It comes out, and it attacks their pawn.", "f6e4"],
      ["They guard it with a knight.", "!c3e4"],
      ["Pawn to a6. It looks small, but it stops their pieces landing on b5.", "a6b5"],
      ["Their bishop comes out."],
      ["Pawn to e5. You push their knight away and take space in the middle.", "e5d4"],
      ["Their knight steps back."],
      ["Bishop to e6. It comes out and guards d5, an important square for you.", "e6d5"],
      ["They guard their middle pawn again.", "!f3e4"],
      ["Bishop to e7. Now you are ready to castle."],
    ],
    plan: ["Now castle, and bring your last knight to d7. Then push your b pawn and play on that side.", "e8g8 b8d7 b7b5"],
  },
  french: {
    rule: "Build a wall, then knock down their middle from the side.",
    say: [
      ["They take space in the middle."],
      ["Pawn to e6. It gets ready to push your next pawn to d5.", "e6d5"],
      ["They take the whole middle."],
      ["Pawn to d5. You hit their middle straight away.", "d5e4"],
      ["They guard it with a knight.", "!c3e4"],
      ["Knight to f6. It comes out, and it attacks the same pawn again.", "f6e4"],
      ["They push past, and attack your knight.", "!e5f6"],
      ["Your knight steps back to d7. From there it helps your next push.", "d7c5"],
      ["They guard their front pawn with another pawn.", "!f4e5"],
      ["Pawn to c5. This is the key move in the French. Their pawns are a chain, and you hit it near the bottom.", "c5d4"],
      ["They guard it with a knight.", "!f3d4"],
      ["Knight to c6. It comes out and presses the same pawn again.", "c6d4"],
      ["They guard it once more.", "!e3d4"],
      ["You take the pawn, so the chain is broken."],
      ["Their knight takes back."],
      ["Bishop to c5. It comes out and presses their knight.", "c5d4"],
    ],
    plan: ["Now castle. Your slow piece is the bishop on c8, behind your own pawns. Push the a and b pawns to make room for it.", "e8g8 a7a6 b7b5"],
  },
  carokann: {
    rule: "Challenge the middle, and get your bishop out before you close the door.",
    say: [
      ["They take space in the middle."],
      ["Pawn to c6. It gets ready to push your next pawn to d5.", "c6d5"],
      ["They take the whole middle."],
      ["Pawn to d5. You hit their middle straight away.", "d5e4"],
      ["They guard it with a knight.", "!c3e4"],
      ["You take the pawn. Now they do not own the middle any more."],
      ["Their knight takes back."],
      ["Bishop to f5. This is the main point of the Caro-Kann. Your bishop gets out before your pawns shut it in, and it attacks their knight.", "f5e4"],
      ["Their knight steps away and attacks your bishop.", "!g3f5"],
      ["Bishop to g6. It is safe there."],
      ["They want to push again and trap your bishop.", "!h4h5 !h5g6"],
      ["Pawn to h6. It makes a safe home for your bishop on h7.", "g6h7"],
      ["Their knight comes out, and wants to jump to e5.", "!f3e5"],
      ["Knight to d7. It comes out, and it guards e5.", "d7e5"],
      ["They push. But you are ready.", "!h5g6"],
      ["Bishop to h7. It is safe, and it still sees a long way.", "h7c2"],
    ],
    plan: ["Now play pawn to e6, knight to f6, bishop out, and castle. Nothing of yours is stuck.", "e7e6 g8f6"],
  },
  kid: {
    rule: "Let them build a big middle, castle first, then hit it.",
    say: [
      ["They take space in the middle."],
      ["Knight to f6. It comes out, and it stops them taking e4 at once.", "f6e4"],
      ["They take more space."],
      ["Pawn to g6. It makes a home for your bishop next to where your king will be.", "f8g7"],
      ["Their knight comes out."],
      ["Bishop to g7. It will look all the way across the board once your knight moves."],
      ["They take the whole middle. In this opening, you let them."],
      ["Pawn to d6. It stops them pushing further, and it gets ready for your big move.", "d6e5"],
      ["Their knight comes out."],
      ["You castle first. Now it is safe to start a fight."],
      ["They get ready to castle."],
      ["Pawn to e5. This is the whole plan. You hit their big middle.", "e5d4"],
      ["They castle."],
      ["Knight to c6. It comes out and presses the middle again.", "c6d4"],
      ["They push past, and attack your knight.", "!d5c6"],
      ["Knight to e7. It heads over to the king side, where you will attack."],
    ],
    plan: ["Now move your knight from f6 out of the way, and push your f pawn at their king.", "f6d7 f7f5"],
  },
  english: {
    rule: "Fight for the middle from the side, with your bishop on the long line.",
    say: [
      ["Pawn to c4. You guard d5 from the side instead of putting a pawn in the middle.", "c4d5"],
      ["They take the middle."],
      ["Knight to c3. It comes out, and it guards d5 as well.", "c3d5 c3e4"],
      ["Their knight comes out."],
      ["Pawn to g3. It makes a home for your bishop.", "f1g2"],
      ["They push into the middle.", "!d5c4"],
      ["You take it. A side pawn for a middle pawn is a good deal."],
      ["Their knight takes back."],
      ["Bishop to g2. It looks along the longest line on the board, and it attacks their knight.", "g2d5"],
      ["Their knight steps away."],
      ["Knight to f3. It comes out, and it attacks their pawn.", "f3e5"],
      ["They guard it.", "!c6e5"],
      ["You castle. Your king is safe behind the bishop."],
      ["They get ready to castle."],
      ["Pawn to d3. It lets your last bishop out, and it guards e4.", "c1e3 d3e4"],
      ["They castle."],
    ],
    plan: ["Now push your a and b pawns on the queen side. Your long bishop helps them from far away.", "a2a3 b2b4"],
  },
};

// The words around the moves. Kept here so the recordings match them exactly.
export const openingWords = (op) => ({
  intro: `${op.name}. You play this as ${op.forWhite ? "White" : "Black"}. ${GOALS}`,
  idea: `Here is the one idea to remember. ${OPENING_TALKS[op.id].rule}`,
  other: "They will not always play these moves, and that is fine. If they surprise you, go back to the three goals, and do the one you have not done yet. Now try it yourself.",
});
export const wrongWords = (step, second) =>
  (step.soft ? "That move is allowed, but I am looking for a different one. " : "Not that one. ") + (second ? "Follow the blue arrow." : step.hint);
export const fitWords = (fit, name) =>
  `As White, play the ${name(fit.white[0])}. ${fit.white[1]} As Black, play the ${name(fit.black[0])}. ${fit.black[1]}`;

const NEW = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// In the order to learn them. "practise" is what to do straight after.
export const COURSE = [
  {
    id: "worth", name: "What each piece is worth", color: "w",
    steps: [
      { fen: NEW, say: "Every piece has a price. When you know the prices, you know which swaps are good for you." },
      { say: "A pawn is worth 1.", names: { d2: "1", e2: "1" } },
      { say: "Knights and bishops are worth 3 each.", names: { b1: "3", g1: "3", c1: "3", f1: "3" } },
      { say: "A rook is worth 5, and the queen is worth 9.", names: { a1: "5", h1: "5", d1: "9" } },
      { say: "The king has no price. If you lose him, the game is over.", names: { e1: "king" } },
      { fen: "6k1/5p1p/1b3rp1/3N4/8/8/5PPP/6K1 w - - 0 1", say: "Your turn. Your knight can take the bishop or the rook. Take the one that is worth more.", names: { b6: "3", f6: "5" }, ask: ["Nxf6+"], right: "Yes. A rook is worth 5 and a bishop is worth 3.", hint: "The rook is worth 5. The bishop is only worth 3." },
      { say: "So before you swap, count. Give 3 and get 5 is good. Give 9 and get 5 is bad." },
    ],
  },
  {
    id: "free", name: "Take what is free", color: "w", practise: { motif: "Win material" },
    steps: [
      { fen: "r4rk1/ppp2ppp/3p4/n3p3/8/5N2/PPPQ1PPP/R3R1K1 w - - 0 1", say: "At your level, most games are won by taking pieces nobody is guarding. We call those free pieces." },
      { say: "Look at their pawn on e5. Your knight can take it, but the pawn on d6 guards it. You would lose a knight for a pawn.", show: "f3e5 !d6e5" },
      { say: "Now look at every other piece of theirs. One has no guard at all. Take it.", ask: ["Qxa5"], right: "Yes. Nothing guards that knight, so it was free. That is 3 points for nothing.", hint: "Look at the edge of the board. Your queen can see it." },
      { say: "Do this on every turn. Look at each of their pieces and ask, who guards it?" },
    ],
  },
  {
    id: "safe", name: "Keep your own pieces safe", color: "w", practise: { elo: 400 },
    steps: [
      { fen: "r2q1rk1/pb3ppp/1p2pn2/2p5/3N4/2P1P3/PP1BQPPP/R4RK1 w - - 0 1", say: "They want free pieces too. So after every move they make, ask one question. What does that move attack?" },
      { say: "They just pushed a pawn, and it attacks your knight. A pawn is worth 1 and your knight is worth 3. You cannot let them take it.", show: "!c5d4" },
      { say: "Move the knight back to a safe square.", ask: ["Nf3", "Nb3", "Nc2"], right: "Good. Your knight is safe, and so is everything else.", hint: "Move the knight back towards your own side, where your pieces guard it." },
      { say: "In a practice game, the red squares show you this. In a ranked game, you have to see it yourself. So make it a habit now." },
    ],
  },
  {
    id: "scholar", name: "Stop the four move checkmate", color: "b",
    steps: [
      { fen: NEW, say: "There is a common trick that ends the game in four moves. Learn it once, and you can always stop it. You are Black here." },
      { move: "e4", say: "They start with the middle pawn." },
      { move: "e5", say: "You do the same." },
      { move: "Qh5", say: "Here it comes. The queen comes out early, and it attacks your pawn on e5.", show: "!h5e5" },
      { move: "Nc6", say: "Guard the pawn with a knight. You also get a piece out.", show: "c6e5" },
      { move: "Bc4", say: "Now two pieces look at f7. If you do nothing, the queen takes there, and it is checkmate.", show: "!h5f7 !c4f7" },
      { say: "Stop it. Find a pawn move that attacks the queen and blocks her at the same time.", ask: ["g6"], soft: true, right: "Yes. The queen has to run.", hint: "Push the pawn in front of your king side knight one square." },
      { move: "Qf3", say: "She tries again from the front. She still looks at f7.", show: "!f3f7" },
      { say: "Block her with your other knight.", ask: ["Nf6"], soft: true, right: "Yes. The trick is over. You have two knights out, and their queen is in the way of their own pieces.", hint: "Your king side knight can step in front of f7." },
      { say: "And never try this trick yourself. Good players stop it, and then your queen gets chased around." },
    ],
  },
  {
    id: "look", name: "Checks, captures, threats", color: "w", practise: { motif: "Forcing check" },
    steps: [
      { fen: "rnbqkb1r/pp2pppp/3p4/8/4n3/2P2N2/PP3PPP/RNBQKB1R w KQkq - 0 1", say: "Before every move, look for three things, always in this order. Checks. Captures. Threats." },
      { say: "Checks come first, because they must answer a check. They have no time for anything else." },
      { say: "Look at their knight on e4. Nothing guards it. But no piece of yours attacks it yet.", show: "!e4f2" },
      { say: "Find a check with your queen that also looks at that knight.", ask: ["Qa4+"], right: "Yes. They must save the king, and then you take the knight.", hint: "The queen can check along the line from a4 to e8." },
      { say: "One move, two jobs. That is how most pieces are won. Look for checks first, every single turn.", show: "a4e8 a4e4" },
    ],
  },
  {
    id: "goals", name: "The three goals of every opening", color: "w", practise: { style: true },
    steps: [
      { fen: NEW, say: "You do not need to remember lots of moves. Every opening wants the same three things." },
      { say: "Goal one. Fight for the middle. These four squares are the most important on the board.", names: { d4: "1", e4: "1", d5: "1", e5: "1" }, show: "e2e4 d2d4" },
      { fen: "4k3/8/8/8/3N4/8/8/4K3 w - - 0 1", say: "Here is why. A knight in the middle can jump to eight squares.", show: "d4b3 d4b5 d4c6 d4e6 d4f5 d4f3 d4e2 d4c2" },
      { fen: "4k3/8/8/8/8/8/8/N3K3 w - - 0 1", say: "In the corner, it can only jump to two.", show: "a1b3 a1c2" },
      { fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1", say: "Goal two. Get your pieces out. A bishop still at home is not helping you. Bring a bishop or knight out towards the middle.", ask: ["Bc4", "Bb5", "Nc3", "Be2"], soft: true, right: "Good. That piece has a job now.", hint: "Your bishop on f1 has a clear path." },
      { fen: "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1", say: "Goal three. Castle. Your king is safer in the corner, and your rook joins the game. Move your king two squares to the right.", ask: ["O-O"], soft: true, right: "Yes. Your king is safe.", hint: "Pick up the king and move it to g1. The rook jumps over by itself." },
      { say: "If you do not know what to play at the start of a game, ask which goal you have not done yet. Then do that one." },
    ],
  },
  {
    id: "castle", name: "When you can castle", color: "w",
    steps: [
      { fen: "r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 0 1", say: "Your king can castle to either side. He moves two squares, and the rook jumps to his other side.", show: "e1g1 e1c1" },
      { say: "There are rules. The king and that rook must not have moved yet, and nothing can stand between them." },
      { fen: "r3k2r/ppp2ppp/2n2n2/2b1p3/8/2NP1N2/PPP3PP/R1BQK2R w KQkq - 0 1", say: "Here you cannot castle. Their bishop looks at g1, and your king may not land on an attacked square.", show: "!c5g1" },
      { fen: "r2qk2r/ppp2ppp/2n2n2/4p3/1b2P3/2N2N2/PPPB1PPP/R2QKB1R w KQkq - 0 1", say: "And here something is in the way. Your bishop has to move before you can castle on the king side.", show: "f1b5" },
      { fen: "r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 1", say: "Now everything is clear. Castle.", ask: ["O-O"], soft: true, right: "Good. Try to do this in your first ten moves, every game.", hint: "Pick up the king and move it to g1." },
      { say: "Then leave the three pawns in front of your king alone. They are his wall.", names: { f2: "wall", g2: "wall", h2: "wall" } },
    ],
  },
  {
    id: "backrank", name: "Checkmate on the back row", color: "w", practise: { motif: "Mate in one" },
    steps: [
      { fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", say: "Look at their king. His own pawns are a wall, but the wall also traps him.", names: { f7: "wall", g7: "wall", h7: "wall" } },
      { say: "Finish the game.", ask: ["Re8#"], right: "Checkmate. He cannot move up, because his own pawns are in the way.", hint: "Take your rook all the way to their back row." },
      { fen: "2r3k1/1R3ppp/p7/8/8/P7/1P3PPP/6K1 w - - 0 1", say: "Now the same thing can happen to you. Their rook wants to drop to your back row.", show: "!c8c1 !c1g1" },
      { say: "Give your king a way out.", ask: ["h3", "g3", "h4", "g4", "f3", "f4", "Kf1"], soft: true, right: "Good. Now he can always step up. That little hole saves games.", hint: "Push one of the pawns in front of your king." },
      { say: "Whenever a rook or queen can reach the back row, check if the king has a way out. Theirs and yours." },
    ],
  },
  {
    id: "queenmate", name: "Checkmate with the queen", color: "w", practise: { endgame: "queen" },
    steps: [
      { fen: "8/8/8/4k3/8/8/8/1Q2K3 w - - 0 1", say: "You have a queen left and they have only a king. You must be able to win this. It takes three steps." },
      { say: "Step one. Your queen makes a box, and she makes it smaller and smaller. The king gets pushed to the edge.", move: "Qb4", show: "b4h4" },
      { say: "Step two. Your own king walks up to help. The queen cannot do it alone.", show: "e1e2 e2e3" },
      { fen: "4k3/8/4K3/8/8/8/8/1Q6 w - - 0 1", say: "Step three. Their king is on the edge and yours stands in front of him. Finish it.", ask: ["Qb8#"], right: "Checkmate.", hint: "Take the queen to the back row." },
      { fen: "7k/8/6Q1/8/8/8/8/6K1 b - - 0 1", say: "Watch out for this. Their king has no move, but he is not in check. That is stalemate, and the game is a draw. You throw away a win.", show: "!h8g8 !h8h7" },
      { say: "So before every queen move, check that their king still has a square to go to, unless it is checkmate." },
    ],
  },
  {
    id: "rooks", name: "Checkmate with two rooks", color: "w", practise: { endgame: "two-rooks" },
    steps: [
      { fen: "8/8/8/6k1/R7/1R6/8/6K1 w - - 0 1", say: "Two rooks walk up the board like climbing a ladder. One rook holds a row, and the other one checks." },
      { say: "Your rook on a4 is a wall. The king cannot cross it. Now check him with the other rook.", show: "a4h4", ask: ["Rb5+"], soft: true, right: "Yes. He has to go up.", hint: "Move the rook from b3 to b5." },
      { move: "Kf6", say: "He goes up a row. Now this rook is the wall.", show: "b5h5" },
      { say: "Climb again. Check with the other rook.", ask: ["Ra6+"], soft: true, right: "Good.", hint: "The rook on a4 jumps over to a6." },
      { move: "Ke7", say: "Up again.", show: "a6h6" },
      { say: "And again.", ask: ["Rb7+"], soft: true, right: "One more to go.", hint: "Rook from b5 to b7." },
      { move: "Kd8", say: "Now he is on the last row. There is nowhere left to go." },
      { say: "Finish it.", ask: ["Ra8#"], right: "Checkmate. That is the ladder.", hint: "Rook from a6 to a8." },
    ],
  },
  {
    id: "fork", name: "The fork: one piece attacks two", color: "w", practise: { motif: "Win a piece" },
    steps: [
      { fen: "r2qk2r/ppp2ppp/2n1b3/8/3PP3/5N2/PPP2PPP/R2QKB1R w KQkq - 0 1", say: "A fork is when one piece attacks two things at once. They can only save one of them." },
      { say: "Even a pawn can do it. Find the pawn move that attacks two pieces.", ask: ["d5"], right: "Yes. The pawn attacks the knight and the bishop, and they can only move one.", hint: "Their knight is on c6 and their bishop is on e6. What is between them?" },
      { say: "There it is. Two arrows from one pawn.", show: "d5c6 d5e6" },
      { fen: "r4rk1/pp3ppp/2q5/3N4/8/8/PPP2PPP/R2Q1RK1 w - - 0 1", say: "Knights are the best at this, because they jump. Here a knight check wins the queen. Find it.", ask: ["Ne7+"], right: "Yes. The king must move, and then you take the queen.", hint: "Find a square where the knight attacks both the king and the queen." },
      { say: "So look for two of their pieces a knight can reach from one square. And watch their knights, because they want to do this to you.", show: "e7g8 e7c6" },
    ],
  },
  {
    id: "pin", name: "The pin: a piece that cannot move", color: "w", practise: { motif: "Win a piece" },
    steps: [
      { fen: "rnbqkb1r/ppp2ppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 0 1", say: "Look at their knight on f6. If it moves, your bishop takes their queen. So it is stuck. That is a pin.", show: "g5d8" },
      { say: "A pinned piece is a bad guard, because it cannot really move. And you can attack it again to win it." },
      { fen: "4k3/ppp2ppp/8/4q3/8/8/PPP2PPP/3R1K2 w - - 0 1", say: "The best pin is against the king, because then it is not allowed to move away. Their queen stands in front of their king. Win her.", ask: ["Re1"], right: "Yes. She cannot step aside, because that would leave the king in check. The best she can do is take your rook, and you take her back.", hint: "Put your rook on the same line as their queen and king." },
      { say: "That is the strongest pin there is. So look for two of their pieces on one line, and put a bishop, rook or queen on that line.", show: "e1e8" },
    ],
  },
  {
    id: "ahead", name: "Swap when you are winning", color: "w", practise: { elo: 600 },
    steps: [
      { fen: "3q1rk1/5pp1/7p/8/8/8/3Q1PPP/R2R2K1 w - - 0 1", say: "You have an extra rook here. When you are ahead, swap pieces. The fewer pieces there are, the more your extra one matters." },
      { say: "Swap the queens.", ask: ["Qxd8"], soft: true, right: "Good. Without queens they cannot attack you, and your extra rook wins the game.", hint: "Your queen can take their queen." },
      { say: "But swap pieces, not pawns. You need a pawn to make a new queen at the end." },
      { say: "And when you are behind, do the opposite. Keep the pieces on, because more pieces give you more chances." },
    ],
  },
  {
    id: "plan", name: "When you have no idea what to do", color: "w", practise: { elo: 600 },
    steps: [
      { fen: "r4rk1/ppp2ppp/2n5/8/8/2N5/PPP2PPP/R4RK1 w - - 0 1", say: "Sometimes there are no checks, no captures and no threats. Then ask one question. Which of my pieces is doing the least?" },
      { say: "Here your rooks are doing nothing. A rook wants a line with no pawns on it.", names: { a1: "idle", f1: "idle" } },
      { say: "Two lines have no pawns at all. Put a rook on one of them.", ask: ["Rfe1", "Rad1", "Rfd1", "Rae1"], soft: true, right: "Good. Now that rook looks all the way down the board.", hint: "The d line and the e line are both open." },
      { say: "So that is your plan when you have no plan. Find the piece that does the least, and give it a job." },
    ],
  },
  {
    id: "review", name: "How to learn from every game", color: "w", practise: { elo: 400 },
    steps: [
      { fen: NEW, say: "This is the last lesson. From here you get better by playing, and by looking back at your games." },
      { say: "One. After every game, press Review this game. I will talk you through your mistakes." },
      { say: "Two. Only look at your two or three worst moves. Press Watch to see why each one went wrong." },
      { say: "Three. Your mistakes are saved in the Mistakes page. Drill them the next day. When you stop repeating them, your rating goes up." },
      { say: "Play a game now, and before every move ask yourself. What are they attacking? Is my move safe?" },
    ],
  },
];

// Three questions. Everything it can suggest is good for a beginner.
export const STYLE = [
  { id: "fun", ask: "How do you want to play?", options: [["attack", "Attacking their king early"], ["safe", "A safe, solid position"], ["both", "A bit of both"]] },
  { id: "memory", ask: "How many moves do you want to remember?", options: [["few", "As few as possible"], ["ok", "Some is fine"]] },
  { id: "pressure", ask: "When someone attacks you, what do you do?", options: [["hit", "Hit back"], ["wall", "Build a wall"], ["calm", "Get my pieces out"]] },
];

export function suitsYou({ fun, memory, pressure }) {
  const white = fun === "attack" ? ["scotch", "It opens the middle on move three, so your pieces get out fast and you can attack."]
    : fun === "both" ? ["italian", "You get your pieces out to good squares and you also aim at their king. It teaches you the most."]
    : memory === "few" ? ["london", "You build the same safe shape nearly every game, so there is very little to remember."]
    : ["qg", "It is solid, and you slowly squeeze them in the middle."];
  const black = pressure === "hit" && memory === "ok" ? ["sicilian", "You fight back from the first move. It has the most to learn, so take it slowly."]
    : pressure === "hit" ? ["carokann", "You hit their middle on move two. The Sicilian hits back harder, but it needs a lot of remembering, so start here."]
    : pressure === "wall" ? ["french", "You build a wall first, and then you knock down their middle."]
    : ["carokann", "It is solid, and none of your pieces get stuck."];
  return { white, black, queen: "If they start with the d pawn, keep it simple. Play pawn to d5, pawn to e6, knight to f6, bishop to e7, and castle." };
}
