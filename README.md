# Threefold

Reviews your chess.com games move by move, then finds the mistakes you repeat across all of them and turns them into practice puzzles. It's named after threefold repetition.

Everything runs in your browser, engine included. There's no server, no account and no daily limit. Your games stay in your browser. It contacts two other sites: chess.com's public API, to fetch the games of the username you enter, and Fontshare, which serves the typeface.

- **Review:** a grade for every move, the better move, and why yours was a mistake.
- **Patterns:** where you lose the most, by game phase, time left, opening and kind of mistake. Bullet, blitz, rapid and daily stay separate.
- **Practice:** your own mistakes as puzzles. They come back after 1, 3 and 7 days.

Grades and accuracy are estimates that follow chess.com's published rules where there are any. They won't always match.

## Run it yourself

You need Node 26.

```bash
npm install
npm run dev
```

`npm test` runs the tests and `npm run build` makes the site in `dist/`. Pushing to `main` publishes it with [publish.yml](.github/workflows/publish.yml).

`index.html` is the front page. The build draws the app's own pieces and boards into it, using a real review of the Opera Game (Paris, 1858). The app is `app.html`, and anyone with saved games goes straight there.

The site's address has to match the repo's name. GitHub fills that in, and a build made anywhere else uses `/threefold/`.

## Licence

Copyright 2026 the Threefold authors. Threefold is free software under the [GNU General Public License, version 3](LICENSE).

- The engine is an unmodified copy of [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2 (GPL-3.0), built from [this source](https://github.com/nmrugg/stockfish.js/tree/6ab3d63f7fe06d609b113f1caff2eac039542843). It's based on [Stockfish](https://github.com/official-stockfish/Stockfish). Its licence is in [public/stockfish-LICENSE.txt](public/stockfish-LICENSE.txt).
- Opening names come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- The pieces, board and move marks were drawn for this project.
- The typeface is [Chillax](https://www.fontshare.com/fonts/chillax) by Indian Type Foundry, under the [ITF Free Font License](https://www.fontshare.com/licenses/itf-ffl). That licence doesn't let its files into this repo, so the pages load it from Fontshare.
- `src/tokens.css` and `src/base.css` started from Hallmark, a design tool ([MIT](src/hallmark-LICENSE.txt)).
- The licences of the other packages are in `licences.txt` in every build.

Threefold isn't made by or connected to Chess.com.
