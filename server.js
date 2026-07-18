const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

app.use(express.static('public'));

const rooms = {};
const users = {};

function calcLineScore(line) {
  let counts = {};
  line.forEach(d => counts[d.val] = (counts[d.val] || 0) + 1);
  let score = 0;
  for (let v in counts) score += (2 * counts[v] - 1) * parseInt(v);
  return score;
}

function nextTurn(room, roomId) {
  room.turn = room.turn === 'green' ? 'red' : 'green';
  room.totalTurns++;
  
  const isFirstTurn = room.totalTurns === 1;
  room.currentDice = { val: Math.floor(Math.random() * 6) + 1, inv: isFirstTurn };
  room.state = 'NORMAL';

  const turnTeamTotal = room.board[room.turn].reduce((sum, line) => sum + line.length, 0);
  if (turnTeamTotal === 9) {
    const oppTeam = room.turn === 'green' ? 'red' : 'green';
    const oppTeamTotal = room.board[oppTeam].reduce((sum, line) => sum + line.length, 0);
    if (oppTeamTotal < 9) {
      room.turn = oppTeam;
    }
  }

  if (room.isAI && room.turn === 'red') {
    setTimeout(() => { triggerAI(roomId); }, 1500);
  }
}

function triggerAI(roomId) {
  const game = rooms[roomId];
  if (!game || game.turn !== 'red') return;

  const diceVal = game.currentDice.val;
  const isInvincible = game.currentDice.inv; // 무적 주사위 여부 확인

  // [유지] 기존 주사위 다시 굴리기(리롤) 로직
  if (game.aiDifficulty === 'hard' && !game.rerollUsed.red && game.state === 'NORMAL') {
    let canDestroy = false;
    for (let i = 0; i < 3; i++) {
      if (game.board.red[i].length < 3 && game.board.green[i].some(d => d.val === diceVal && !d.inv)) {
        canDestroy = true;
      }
    }
    if (diceVal <= 2 && !canDestroy) {
      game.currentDice.val = Math.floor(Math.random() * 6) + 1;
      game.rerollUsed.red = true;
      io.to(roomId).emit('updateBoard', game);
      io.to(roomId).emit('diceRerolled', { team: 'red' });
      setTimeout(() => triggerAI(roomId), 1000);
      return;
    }
  }

  let chosenMove = null;

  if (game.state === 'NORMAL') {
    let availableLines = [];
    for (let i = 0; i < 3; i++) {
      if (game.board.red[i].length < 3) availableLines.push(i);
    }

    if (availableLines.length > 0) {
      if (game.aiDifficulty === 'hard') {
        // ★ 새롭게 다듬은 어려움(Hard) 모드 완벽 로직 ★
        let selectedLine = -1;

        // 1순위: 알까기 최우선 (상대방 진영에 같은 숫자가 있으면 무조건 공격)
        for (let i of availableLines) {
          if (game.board.green[i].some(d => d.val === diceVal && !d.inv)) {
            selectedLine = i; break;
          }
        }

        // 2순위: 무적 주사위 몰빵 (하이리턴 콤보)
        if (selectedLine === -1 && isInvincible) {
          for (let i of availableLines) {
            if (game.board.red[i].some(d => d.val === diceVal)) {
              selectedLine = i; break;
            }
          }
        }

        // 3순위: 일반 주사위 철저한 분산 투자 (알까기 방어 메타)
        if (selectedLine === -1 && !isInvincible) {
          let emptyLines = [];
          let safeLines = [];
          for (let i of availableLines) {
            if (game.board.red[i].length === 0) {
              emptyLines.push(i); // 아예 텅 빈 줄
            } else if (!game.board.red[i].some(d => d.val === diceVal)) {
              safeLines.push(i);  // 내 주사위가 있지만 지금 숫자와 겹치지 않는 줄
            }
          }
          if (emptyLines.length > 0) {
            selectedLine = emptyLines[Math.floor(Math.random() * emptyLines.length)];
          } else if (safeLines.length > 0) {
            selectedLine = safeLines[Math.floor(Math.random() * safeLines.length)];
          }
        }

        // 4순위: 위 조건에 아무것도 해당하지 않으면 남은 빈칸 중 무작위 배치
        if (selectedLine === -1) {
          selectedLine = availableLines[Math.floor(Math.random() * availableLines.length)];
        }
        
        chosenMove = { side: 'red', line: selectedLine };
      } else {
        // [유지] 쉬움(Easy) 모드 - 빈칸 중 무작위 배치
        const randomLine = availableLines[Math.floor(Math.random() * availableLines.length)];
        chosenMove = { side: 'red', line: randomLine };
      }
    }
  } else if (game.state === 'BONUS') {
    // [유지] 보너스 상태(알까기 성공 시 주사위 자유 배치) 로직
    const validMoves = [];
    ['red', 'green'].forEach(side => {
      for (let i = 0; i < 3; i++) {
        if (game.board[side][i].length < 3) {
          let score = 0;
          if (side === 'red') {
            if (diceVal >= 4) score += diceVal * 10;
            const comboCount = game.board.red[i].filter(d => d.val === diceVal).length;
            score += comboCount * 50;
          } else if (side === 'green') {
            if (diceVal <= 2) {
              score += (5 - diceVal) * 30; 
            } else if (diceVal === 3) {
              score += 20; 
            }
          }
          validMoves.push({ side: side, line: i, score: score });
        }
      }
    });

    if (validMoves.length > 0) {
      if (game.aiDifficulty === 'hard') {
        validMoves.sort((a, b) => b.score - a.score);
        const maxScore = validMoves[0].score;
        const bestMoves = validMoves.filter(m => m.score === maxScore);
        chosenMove = bestMoves[Math.floor(Math.random() * bestMoves.length)];
      } else {
        chosenMove = validMoves[Math.floor(Math.random() * validMoves.length)];
      }
    }
  }

  if (chosenMove) {
    processMove(roomId, 'red', chosenMove.side, chosenMove.line);
  }
}

function processMove(roomId, myTeam, targetSide, lineIndex) {
  const game = rooms[roomId];
  if (!game) return;
  const oppTeam = myTeam === 'green' ? 'red' : 'green';

  game.shake = false;
  game.destroyedLine = null;
  game.destroyedVal = null;
  game.strikerTeam = null;

  if (game.turn !== myTeam || game.board[targetSide][lineIndex].length >= 3) return;

  if (game.state === 'NORMAL') {
    if (targetSide !== myTeam) return;

    // ★ 수정됨: 주사위를 놓는 플레이어(myTeam)를 주인(owner)으로 기록
    const placedDice = { ...game.currentDice, owner: myTeam };
    game.board[myTeam][lineIndex].push(placedDice);

    let destroyedCount = 0;
    game.board[oppTeam][lineIndex] = game.board[oppTeam][lineIndex].filter(d => {
      if (d.val === placedDice.val && !d.inv) {
        destroyedCount++;
        return false;
      }
      return true;
    });

    if (destroyedCount > 0) {
      game.board[myTeam][lineIndex].pop();
      game.state = 'BONUS';
      game.currentDice = { val: Math.floor(Math.random() * 6) + 1, inv: true };
      
      game.shake = true;
      game.destroyedLine = parseInt(lineIndex);
      game.destroyedVal = placedDice.val;
      game.strikerTeam = myTeam; 

      if (game.isAI && game.turn === 'red') {
        setTimeout(() => { triggerAI(roomId); }, 1500);
      }
    } else {
      nextTurn(game, roomId);
    }
  } else if (game.state === 'BONUS') {
    // ★ 수정됨: 상대방 진영에 놓더라도 던진 사람(myTeam)을 주인으로 기록
    const placedDice = { ...game.currentDice, owner: myTeam };
    game.board[targetSide][lineIndex].push(placedDice);
    nextTurn(game, roomId);
  }

  checkGameOverAndEmit(roomId);
}

function checkGameOverAndEmit(roomId) {
  const game = rooms[roomId];
  const greenTotal = game.board.green.reduce((sum, line) => sum + line.length, 0);
  const redTotal = game.board.red.reduce((sum, line) => sum + line.length, 0);

  if (greenTotal === 9 && redTotal === 9) {
    io.to(roomId).emit('updateBoard', game);
    
    let greenWins = 0, redWins = 0;
    let totalGreenScore = 0, totalRedScore = 0;

    for (let i = 0; i < 3; i++) {
      const gScore = calcLineScore(game.board.green[i]);
      const rScore = calcLineScore(game.board.red[i]);
      totalGreenScore += gScore;
      totalRedScore += rScore;

      if (gScore > rScore) greenWins++;
      else if (rScore > gScore) redWins++;
    }

    let winner = 'draw';
    if (greenWins >= 2) winner = 'green';
    else if (redWins >= 2) winner = 'red';
    else {
      if (totalGreenScore > totalRedScore) winner = 'green';
      else if (totalRedScore > totalGreenScore) winner = 'red';
    }

    io.to(roomId).emit('gameOver', { 
      game, winner, 
      scores: { green: totalGreenScore, red: totalRedScore },
      lineWins: { green: greenWins, red: redWins }
    });
    delete rooms[roomId];
  } else {
    io.to(roomId).emit('updateBoard', game);
  }
}

io.on('connection', (socket) => {
  socket.on('setNickname', (nickname) => {
    users[socket.id] = nickname || '익명';
    socket.emit('lobbyReady');
  });

  socket.on('createRoom', () => {
    const roomId = Math.floor(1000 + Math.random() * 9000).toString();
    rooms[roomId] = {
      isAI: false, board: { green: [[], [], []], red: [[], [], []] },
      turn: 'none', totalTurns: 0, state: 'NORMAL', currentDice: null, 
      shake: false, destroyedLine: null, destroyedVal: null, strikerTeam: null,
      rerollUsed: { green: false, red: false },
      players: { green: { id: socket.id, nick: users[socket.id] }, red: null }
    };
    socket.join(roomId);
    socket.emit('roomCreated', roomId);
  });

  socket.on('joinRoom', (roomId) => {
    const room = rooms[roomId];
    if (room && room.players.red === null && room.players.green.id !== socket.id) {
      room.players.red = { id: socket.id, nick: users[socket.id] };
      socket.join(roomId);
      
      const starter = Math.random() < 0.5 ? 'green' : 'red';
      room.turn = starter === 'green' ? 'red' : 'green';
      nextTurn(room, roomId);

      io.to(room.players.green.id).emit('gameStart', { team: 'green', opponent: room.players.red.nick });
      io.to(room.players.red.id).emit('gameStart', { team: 'red', opponent: room.players.green.nick });
      io.to(roomId).emit('updateBoard', room);
    } else {
      socket.emit('errorMsg', '방이 존재하지 않거나 이미 꽉 찼습니다.');
    }
  });

  socket.on('startAIGame', (difficulty) => {
    const roomId = 'AI_' + Math.floor(1000 + Math.random() * 9000).toString();
    const diffText = difficulty === 'hard' ? '어려움' : '쉬움';
    
    rooms[roomId] = {
      isAI: true, aiDifficulty: difficulty, board: { green: [[], [], []], red: [[], [], []] },
      turn: 'none', totalTurns: 0, state: 'NORMAL', currentDice: null, 
      shake: false, destroyedLine: null, destroyedVal: null, strikerTeam: null,
      rerollUsed: { green: false, red: false },
      players: { green: { id: socket.id, nick: users[socket.id] }, red: { id: 'AI_BOT', nick: `🤖 AI (${diffText})` } }
    };
    
    socket.join(roomId);
    const room = rooms[roomId];
    
    const starter = Math.random() < 0.5 ? 'green' : 'red';
    room.turn = starter === 'green' ? 'red' : 'green';
    nextTurn(room, roomId);

    socket.emit('gameStart', { team: 'green', opponent: room.players.red.nick });
    io.to(roomId).emit('updateBoard', room);
  });

  socket.on('rerollDice', () => {
    let roomId = null;
    for (const id in rooms) {
      if ((rooms[id].players.green && rooms[id].players.green.id === socket.id) || 
          (rooms[id].players.red && rooms[id].players.red.id === socket.id)) {
        roomId = id; break;
      }
    }
    if (!roomId) return;
    const game = rooms[roomId];
    const myTeam = game.players.green.id === socket.id ? 'green' : 'red';

    if (game.turn === myTeam && !game.rerollUsed[myTeam] && game.currentDice) {
      game.currentDice.val = Math.floor(Math.random() * 6) + 1;
      game.rerollUsed[myTeam] = true;
      io.to(roomId).emit('updateBoard', game);
      io.to(roomId).emit('diceRerolled', { team: myTeam });
    }
  });

  socket.on('makeMove', ({ targetSide, lineIndex }) => {
    let roomId = null;
    for (const id in rooms) {
      if ((rooms[id].players.green && rooms[id].players.green.id === socket.id) || 
          (rooms[id].players.red && rooms[id].players.red.id === socket.id)) {
        roomId = id; break;
      }
    }
    if (roomId) {
      const myTeam = rooms[roomId].players.green.id === socket.id ? 'green' : 'red';
      processMove(roomId, myTeam, targetSide, lineIndex);
    }
  });

  socket.on('disconnect', () => {
    delete users[socket.id];
    for (const roomId in rooms) {
      if ((rooms[roomId].players.green && rooms[roomId].players.green.id === socket.id) || 
          (rooms[roomId].players.red && rooms[roomId].players.red.id === socket.id)) {
        io.to(roomId).emit('playerLeft');
        delete rooms[roomId]; break;
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
http.listen(PORT, () => { console.log('서버 실행 중...'); });