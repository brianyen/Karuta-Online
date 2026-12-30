let gameSpaceOpponentEl = document.getElementById("game-space-opponent");
let gameSpaceSelfEl = document.getElementById("game-space-self");
let readyButtonEl = document.getElementById("ready");
let readyDivEl = document.getElementById("ready-div");
let tapoutEl = document.getElementById("tapout");
let tapoutDivEl = document.getElementById("tapout-div");
let deckDisplayEl = document.getElementById("deck-display");
let nextGameDivEl = document.getElementById("next-game-div");
let countdownEl = document.getElementById("countdown");
let answerEl = document.getElementById("answer");
let ownScoreEl = document.getElementById("own-score");
let otherScoreEl = document.getElementById("other-score");
let notificationsEl = document.getElementById("notifications");
let volumeEl = document.getElementById("volume-slider");
let helpEl = document.getElementById("help-popup");
let finishEl = document.getElementById("finish-popup");
let finishMsgEl = document.getElementById("finish-message");
let faultCountEl = document.getElementById("fault-count");
let rerollCountEl = document.getElementById("reroll-count");
let fastestCardEl = document.getElementById("fastest-card");
let contestedCardEl = document.getElementById("contested-card");
let averageTimeEl = document.getElementById("average-time");
let gameEl = document.getElementById("game-ui");
let chatEl = document.getElementById("chat");
let chatDivEl = document.getElementById("chat-div");
let chatHistoryEl = document.getElementById("chat-history");
let chatTextEl = document.getElementById("chat-text");
let chatEnterEl = document.getElementById("chat-enter");
let playlistSelectDivEl = document.getElementById("playlist-select-div");
let toggleDropdownEl = document.querySelector(".toggle-dropdown");
let optionsDropdownEl = document.querySelector(".options-dropdown");
let optionsDropdownWrapperEl = document.getElementById("options-dropdown-size-wrapper");
let deckFilterEl = document.getElementById("deck-filter");
let toggleTextEl = document.getElementById("toggle-text");

let images = {};
let mapping = {};
let logs = [];

let correct = true;
let dragged = null;
let songStart = null;
let faultedSelf = -1;
let faultedOpponent = -1;
let toPass = 0;
let toPassCards = [];
let wrongCards = [];
let timeoutActive = false;
let passActive = false;
let gameFinished = false;

let params = new URLSearchParams(document.location.search);
let room_key = params.get("room"); 
let deck;
let audioContext = new (window.AudioContext || window.webkitAudioContext)();
let gainControl = audioContext.createGain();
let oscillate = audioContext.createOscillator();
let gainSilent = audioContext.createGain();
let currentSongBuff = null;
let currentNode = null;
let currentSong = "";
let correctSide = "";
let nextRoom = "";
let nextDeckName = null;
let init = false;
let addReplacementHandlers = false;
let canTapOut = true;
let canReady = true;

let ownScore = -1; // eventually replace with tracking full card decks i think
let otherScore = -1;

let playerID = sessionStorage.getItem("playerID") || crypto.randomUUID();
sessionStorage.setItem("playerID", playerID);
const socket = io();
gainControl.gain.value = parseFloat(volumeEl.value);
gainControl.connect(audioContext.destination);

oscillate.frequency.value = 20;
gainSilent.gain.setValueAtTime(0.0005, audioContext.currentTime);
oscillate.connect(gainSilent);
gainSilent.connect(audioContext.destination);
oscillate.start();

socket.on('connect', () => {
    console.log("Connection established");
    socket.emit('join_game', { room: room_key, player_id: playerID })
});

socket.on('1p_room', (e) => {
    deck = e.deck.replace(/\.[a-zA-Z0-9]+$/, '');
    loadCustom();
    deckDisplayEl.innerHTML = "Deck: " + deck;
});

socket.on('2p_room', (e) => {
    tapoutDivEl.style.display = "none";
    canTapOut = true;
    tapoutEl.style.backgroundColor = "white";
    correct = true;
    readyDivEl.style.display = "block";

    if (!timeoutActive) {
        canReady = true;
    }

    if (!init) {
        init = true;
        initGameState(e);
    }
    init = true;
});

socket.on('pass_cards', (e) => {
    passCardsHandler(e);
});

socket.on('start_sync', (e) => {
    startSyncHandler(e)
});

socket.on('start_playing', (e) => {
    countdown.innerHTML = "Round starting in 3...";

    setTimeout(() => {
        countdown.innerHTML = "Round starting in 2..."
    }, 1000)

    setTimeout(() => {
        countdown.innerHTML = "Round starting in 1..."
    }, 2000)

    async function thirdTimeoutHandler() {
        if (!currentSongBuff) {
            console.error("Error: Song buffer isn't prepared, retrying in 500ms");
            setTimeout(thirdTimeoutHandler, 500);
        }
        countdownEl.innerHTML = "Round Started"
        currentSong = e.song;

        currentNode = audioContext.createBufferSource();
        currentNode.buffer = currentSongBuff;
        currentNode.connect(gainControl);
        songStart = audioContext.currentTime + 0.1
        currentNode.start(songStart, e.start_time);

        readyDivEl.style.display = 'none';
        readyButtonEl.style.backgroundColor = "white";
        tapoutDivEl.style.display = 'block';
        canTapOut = true;
        tapoutEl.style.backgroundColor = "white";
        correct = false;
        faultedSelf = -1;
        faultedOpponent = -1;
        answerEl.innerHTML = "Now playing...";

        let card = document.getElementById(currentSong);
        if (card != null) {
            correctSide = card.parentElement.id;
        } else {
            correctSide = "";
        }
    }

    setTimeout(thirdTimeoutHandler, 3000);
});

socket.on('round_results', (e) => {
    console.log("Handling round results")
    let winner = e.winner;
    let remove = e.remove;
    let add = e.add;

    faultCount = 0;
    if (faultedSelf == 1) {
        faultCount++;
    }
    if (faultedOpponent == 1) {
        faultCount++;
    }
    if (faultCount == 0) {
        faultCount = -1;
    }

    let target = (remove === "") ? null : document.getElementById(remove);
    let faultParams = { fault_status: faultCount, player_id: playerID, room: room_key };

    countdownEl.innerHTML = "Round is finished"
    answerEl.innerHTML = "Song name: " + currentSong;
    
    if (target != null && winner === "") {
        addNextCard(target, add, faultParams).then((res) => {
            if (!res) {
                target.removeEventListener("mousedown", handleSongChoice);
                target.innerHTML = "";
                target.style.border = "none";
                target.style.backgroundColor = "transparent";
                target.style.cursor = "auto";
                target.id = "";
                target.draggable = false;
                if (target.parentElement.id == "game-space-self") {
                    ownScore--;
                } else {
                    otherScore--;
                }
                updateScores();
            }
        });
    } else if (target != null) {
        target.style.outline = "4px solid red";
        target.style.outlineOffset = "-4px";
        target.removeEventListener("mousedown", handleSongChoice);
        target.draggable = false;
        setTimeout(() => {
            target.innerHTML = "";
            target.style.border = "none";
            target.style.backgroundColor = "transparent";
            target.style.cursor = "auto";
            target.id = "";
            target.style.outline = "";
            target.style.outlineOffset = "";
        }, 1500);
    }

    socket.emit('fault_msg', faultParams);
    let displayTitle = mapping[currentSong] || currentSong;
    if (winner === playerID) {
        ownScore--;
        updateLogs("RESULT: You won the card " + displayTitle);
    } else if (winner === "") {
        if (remove != "" && add != "") {
            let addDisplayTitle = mapping[add] || add;
            updateLogs("REROLL: You rerolled " + displayTitle + " into " + addDisplayTitle);
        } else if (remove != "") {
            updateLogs("REROLL: You rerolled " + displayTitle + " with no dead cards remaining");
        } else {
            updateLogs("DEAD CARD: " + displayTitle);
        }
    } else {
        otherScore--;
        updateLogs("RESULT: Opponent won the card " + displayTitle);
    }

    wrongCards.forEach(card => {
        card.style.outline = "";
        card.style.outlineOffset = "";
    })
    wrongCards = [];

    updateScores();

    correct = true;
    canTapOut = false;
    tapoutEl.style.backgroundColor = "#d0d0d0";

    faultedSelf = -1;
    faultedOpponent = -1;
})

socket.on('fault_response', (e) => {
    console.log("Handling faults")
    let displayName = mapping[currentSong] || currentSong;
    Object.keys(e.args).forEach(key => {
        if (key === playerID) {
            if (e.args[key] == 1) {
                updateLogs("FAULT: You faulted when " + displayName + " was playing.");
                ownScore += 1;
                otherScore -= 1;
            } else if (e.args[key] == 2) {
                updateLogs("FAULT: You faulted twice when " + displayName + " was playing.");
                ownScore += 2;
                otherScore -= 2;
            }
        } else {
            if (e.args[key] == 1) {
                updateLogs("FAULT: Opponent faulted when " + displayName + " was playing.");
                ownScore -= 1;
                otherScore += 1;
            } else if (e.args[key] == 2) {
                updateLogs("FAULT: Opponent faulted twice when " + displayName + " was playing.");
                ownScore -= 2;
                otherScore += 2;
            }
        } 
        updateScores();
    })
})

socket.on('update_passes', (e) => {
    countdownEl.innerHTML = "Finished passing cards.";

    let toSwitch = e.to_switch;
    for (let cardTitle of toSwitch) {
        let cardEl = document.getElementById(cardTitle);
        let emptyCard = document.createElement("div");
        emptyCard.id = "";
        emptyCard.className = "card";
        emptyCard.style.border = "none";
        emptyCard.style.backgroundColor = "transparent";
        emptyCard.style.cursor = "auto";
        emptyCard.draggable = false;
        addDragEvents(emptyCard);

        let displayTitle = mapping[cardEl.id] || cardEl.id;

        if (cardEl.parentElement === gameSpaceSelfEl) {
            gameSpaceSelfEl.replaceChild(emptyCard, cardEl);
            updateLogs(`SEND: You sent ${displayTitle}`);
            let found = false;
            for (let child of gameSpaceOpponentEl.children) {
              if (child.id == "" || child.id == null) {
                gameSpaceOpponentEl.replaceChild(cardEl, child);
                found = true;
                break;
              }
            }
            if (!found) {
              gameSpaceOpponentEl.appendChild(cardEl);
            }
        } else {
            gameSpaceOpponentEl.replaceChild(emptyCard, cardEl);
            updateLogs(`SEND: Your opponent sent ${displayTitle}`);
            let found = false;
            for (let child of gameSpaceSelfEl.children) {
              if (child.id == "" || child.id == null) {
                gameSpaceSelfEl.replaceChild(cardEl, child);
                found = true;
                break;
              }
            }
            if (!found) {
              gameSpaceSelfEl.appendChild(cardEl);
            }
        }
    }
});

socket.on('re_emission', (e) => {
    console.log("Entering re-emission")
    if (init) {
        return;
    }
    deck = e.deck.replace(/\.[a-zA-Z0-9]+$/, '');
    countdownEl.innerHTML = "Round Started"
    readyDivEl.style.display = 'none';
    tapoutDivEl.style.display = 'block';
    correct = true;
    faultedSelf = -1;
    faultedOpponent = -1;
    answerEl.innerHTML = "The page was reloaded, so this round is forfeited"
    socket.emit('sync_ready', { room: room_key, player_id: playerID })
    init = true;
    initGameState(e);
    tapOut();
})

socket.on('game_finished', (e) => {
    gameFinished = true;
    finishEl.style.display = "block";
    if (e.winner === playerID) {
        finishMsgEl.innerHTML = "Game is finished! You won.";
    } else if (e.winner === "") {
        finishMsgEl.innerHTML = "Game is finished!";
    } else {
        finishMsgEl.innerHTML = "Game is finished! You lost."
    }
    let stats = e.stats[playerID]
    if (stats == null || Object.keys(stats).length == 0) {
        console.error("stats was somehow bugged")
        console.log(e)
    } else if (e.winner != "") {
        faultCountEl.innerHTML = `You faulted ${stats.fault_count} times`;
        rerollCountEl.innerHTML = `You rerolled ${stats.reroll_count} cards`;
        fastest_song_arr = stats.fastest_song;
        if (fastest_song_arr.length == 2 && fastest_song_arr[1] >= 0) {
            songTitle = mapping[fastest_song_arr[0]] || fastest_song_arr[0];
            fastestCardEl.innerHTML = `You got the song ${songTitle} in ${Math.round(fastest_song_arr[1] * 1000) / 1000} seconds`;
        }
        contested_song_arr = stats.contested_song;
        if (contested_song_arr.length == 2) {
            songTitle = mapping[contested_song_arr[0]] || contested_song_arr[0];
            contestedCardEl.innerHTML = `You won the song ${songTitle} by ${Math.round(contested_song_arr[1] * 1000) / 1000} seconds`;
        }
        if (stats.average_time > 0) {
            averageTimeEl.innerHTML = `You averaged ${Math.round(stats.average_time * 1000) / 1000} seconds for the songs you got`;
        }
    }
    document.addEventListener('keyup', hideFinishHelper);
    readyDivEl.style.display = 'none';
    tapoutDivEl.style.display = 'none';
    nextGameDivEl.style.display = 'block';
    nextRoom = e.next_code;
})

socket.on('room_missing', () => [
    alert("attempted to join nonexistent or invalid room")
])

socket.on('room_full', () => {
    alert("issue while joining room, it may be full")
})

socket.on('confirm_message', (e) => confirmChat(e));

socket.on('ping_check', (server_callback) => { server_callback(); })

async function startSyncHandler(e) {
    try {
        canReady = false;
        countdown.innerHTML = "Syncing audio tracks..."
        
        if (currentNode) {
            currentNode.stop();
            currentNode.disconnect();
            currentNode = null;
        }

        const response = await fetch(e.audio_url);
        if (!response.ok) {
            throw new Error(`Error with fetching audio: ${response.status}`);
        }
        const buff = await response.arrayBuffer();
        currentSongBuff = await audioContext.decodeAudioData(buff);
        socket.emit('sync_ready', { room: room_key, player_id: playerID });
    } catch (error) {
        setTimeout(() => {startSyncHandler(e)}, 1000);
        console.error("Error: " + error)
    }
}

async function passCardsHandler(e) {
    if (passActive) {
        return;
    }
    if (!init) {
        await initGameState(e);
    }
    init = true;

    tapoutDivEl.style.display = "none";
    canTapOut = true;
    tapoutEl.style.backgroundColor = "white";
    correct = true;
    readyDivEl.style.display = "none";
    canReady = false;

    toPass = e.passes[playerID];
    if (toPass > 0) {
        countdownEl.innerHTML = `Please choose ${toPass} cards to give to your opponent.`;
    } else {
        countdownEl.innerHTML = "Waiting for opponent to pass you cards...";
        return;
    }

    passActive = true;
    toPassCards = [];
    for (let card of gameSpaceSelfEl.children) {
        if (card.id === "") {
            continue;
        } 
        if (card.style.outline.includes("red")) {
            addReplacementHandlers = true;
            continue;
        }
        card.removeEventListener("mousedown", handleSongChoice);
        card.addEventListener("click", passCardsClickHandler);
    }
}

function passCardsClickHandler(event) {
    if (toPass <= 0) {
        console.log("topass too low: " + toPass)
        return;
    }
    let target = (event.target.id === "") ? event.target.parentElement : event.target;
    for (let i = 0; i < toPassCards.length; i++) {
        if (toPassCards[i] === target) {
            toPassCards.splice(i, 1);
            target.style.outline = "";
            target.style.outlineOffset = "";
            toPass++;
            countdownEl.innerHTML = `Please choose ${toPass} cards to give to your opponent.`;
            return;
        }
    }

    toPassCards.push(target)
    target.style.outline = "4px solid #237554";
    target.style.outlineOffset = "-4px";
    toPass--;

    if (toPass === 0) {
        let params = [];
        passActive = false;
        for (let card of toPassCards) {
            card.style.outline = "";
            card.style.outlineOffset = "";
            params.push(card.id);
        }
        toPassCards = [];
        for (let card of gameSpaceSelfEl.children) {
            if (card.id == "") {
                continue;
            } 
            card.removeEventListener("click", passCardsClickHandler);
            card.addEventListener("mousedown", handleSongChoice);
        }
        addReplacementHandlers = false;
        socket.emit('pass_done', { cards: params, room: room_key, player_id: playerID });
    } else {
        countdownEl.innerHTML = `Please choose ${toPass} cards to give to your opponent.`;
    }
}

function handleSongChoice(event) {
    if (correct) {
        return;
    }
    let target = (event.target.id === "") ? event.target.parentElement : event.target;
    chosenTitle = target.id;

    if (currentSong === chosenTitle) {
        let ownSide = gameSpaceSelfEl.contains(target);
        correct = true;
        target.removeEventListener("mousedown", handleSongChoice);
        target.innerHTML = "";
        target.style.border = "none";
        target.style.backgroundColor = "transparent";
        target.style.cursor = "auto";
        target.id = "";
        target.draggable = false;

        let timeForCard;
        let timestamp = audioContext.getOutputTimestamp?.();
        if (timestamp && timestamp.contextTime > 0 && timestamp.performanceTime > 0) {
            timeForCard = timestamp.contextTime + (event.timeStamp - timestamp.performanceTime) / 1000;
        } else {
            let latency = audioContext.outputLatency || audioContext.baseLatency || 0;
            timeForCard = (audioContext.currentTime - latency) + (event.timeStamp - performance.now()) / 1000;
        }
        timeForCard = Math.round((timeForCard - songStart) * 1000) / 1000;

        countdownEl.innerHTML = "Waiting for round results..."
        socket.emit('player_response', { player_id: playerID, room: room_key, response_time: timeForCard, own_side: ownSide });
        updateLogs(`TIME: You took ${timeForCard} seconds to click on ${mapping[currentSong] || currentSong}`)
        canTapOut = false;
        tapoutEl.style.backgroundColor = "#d0d0d0";
    } else if (!correct) {
        wrongCards.push(target);
        target.style.outline = "4px solid red";
        target.style.outlineOffset = "-4px";
        if (target.parentElement.id != correctSide) {
            if (target.parentElement.id == "game-space-self") {
                faultedSelf = 1;
            } else if (target.parentElement.id == "game-space-opponent") {
                faultedOpponent = 1;
            }
        }
    }
}

function addNextCard(toReplace = null, nextCardTitle = null, faultParams = {}) {
    return new Promise((resolve) => {
        if (nextCardTitle === "") {
            resolve(false);
            return;
        }

        toReplace.style.outline = "4px solid red";
        toReplace.style.outlineOffset = "-4px";
        canReady = false;
        correct = true;
        timeoutActive = true;
        setTimeout(() => {
            toReplace.parentElement.replaceChild(createCardElement(nextCardTitle), toReplace);
            let next = document.getElementById(nextCardTitle);
            toReplace.style.outline = "4px solid red";
            toReplace.style.outlineOffset = "-4px";
            canReady = true;
            setTimeout(() => {
                toReplace.style.outline = "";
                toReplace.style.outlineOffset = "";
                timeoutActive = false;
                resolve(true);
            }, 1500);
        }, 1500);
    });
}

function createCardElement(songTitle) {
    let songCard = document.createElement("div");

    let cardImage = document.createElement("img");
    let cardText = document.createElement("canvas");
    songCard.appendChild(cardImage);
    songCard.appendChild(cardText);
        
    songCard.className = "card";
    songCard.id = songTitle;
    cardImage.className = "card-image";
    cardText.className = "card-text";
    cardImage.draggable = false;
    songCard.draggable = true;

    cardText.height = 200;
    cardText.width = 104;
    
    let cardTitle = (mapping[songTitle] != undefined) ? mapping[songTitle] : songTitle;

    if (addReplacementHandlers) {
        songCard.addEventListener("click", passCardsClickHandler);
    } else {
        songCard.addEventListener("mousedown", handleSongChoice);
    }

    addDragEvents(songCard);

    let context = cardText.getContext("2d");
    context.font = "bold 12px Arial";
    context.fillStyle = "black";
    context.textAlign = "center";
    context.textBaseline = "top";
    context.globalAlpha = 0.999;
    if (cardTitle.slice(-4) === ".mp3") {
        cardTitle = cardTitle.slice(0, -4);
    } 
    addWrappedCanvasText(context, cardTitle, cardText.width / 2, 20, cardText.width - 10, 14);
    cardImage.src = images[songTitle] || "";

    return songCard;
}

async function loadCustom() {
    return new Promise((resolve) => {
        fetch("/get-mapping?filename=" + deck + ".json")
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                console.log("No custom text");
            } else {
                mapping = data;
            }

            fetch("/get-images?filename=" + deck + ".json")
            .then(response => response.json())
            .then(data => {
                if (data.error) {
                console.log("No custom images")
                resolve(true);
                } else {
                Object.keys(data).forEach((k) => {
                    images[k] = data[k];
                })
                resolve(true);
                }
            });
        });
    })
}

function toggleReady() {
    if (!canReady) {
        return;
    }
    let checkedStatus = readyButtonEl.style.backgroundColor != "#d0d0d0" && readyButtonEl.style.backgroundColor != "rgb(208, 208, 208)";
    if (checkedStatus) {
        readyButtonEl.style.backgroundColor = "#d0d0d0";
        socket.emit('player_ready', { player_id: playerID, room: room_key });
    } else {
        readyButtonEl.style.backgroundColor = "white";
        socket.emit('player_unready', { player_id: playerID, room: room_key });
    }

    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }
}

function addDragEvents(songCard) {
    songCard.addEventListener("dragenter", (event) => {
        event.preventDefault()
        if (correct && dragged != null && songCard.parentElement == gameSpaceSelfEl && dragged.parentElement == gameSpaceSelfEl) {
            const draggedElementId = event.dataTransfer.getData("text/plain");
            songCard.style.outline = "4px solid #6fb5cf";
            songCard.style.outlineOffset = "-4px";
        }
    });

    songCard.addEventListener("dragover", (event) => {
        event.preventDefault();
    })

    songCard.addEventListener("dragleave", (event) => {
        if (correct && dragged != null && !songCard.contains(event.relatedTarget)) {
            songCard.style.outline = "";
            songCard.style.outlineOffset = "";
        }
    });

    songCard.addEventListener("dragstart", (event) => {
        if (correct) {
            dragged = event.target;
        }
    });

    songCard.addEventListener("dragend", (event) => {
        if (correct) {
            dragged = null;
        }
    });

    songCard.addEventListener("drop", (event) => {
        songCard.style.outline = "";
        songCard.style.outlineOffset = "";

        if (correct && dragged && dragged.id != event.target.parentElement.id && dragged.id != event.target.id && 
                event.target.parentElement == gameSpaceSelfEl && dragged.parentElement == gameSpaceSelfEl) {
            let dummy = createCardElement("");
            gameSpaceSelfEl.replaceChild(dummy, dragged);
            gameSpaceSelfEl.replaceChild(dragged, songCard);
            gameSpaceSelfEl.replaceChild(songCard, dummy);
        }
    });
}

function tapOut() {
    if (!canTapOut) {
        return;
    }
    console.log("attempting to tap out");
    correct = true;
    countdownEl.innerHTML = ("Waiting for round results...")
    socket.emit('player_response', { player_id: playerID, room: room_key, response_time: -2 })
    canTapOut = false;
    tapoutEl.style.backgroundColor = "#d0d0d0";
}

function confirmNavigation(e) {
    if (
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.altKey ||
        e.button !== 0
    ) {
        return;
    }

    res = confirm("Are you sure you want to leave the room?");
    if (res) {
        socket.emit('leave_room', { room: room_key, player_id: playerID });
    }
    return res;
}

function showHelp() {
    helpEl.style.display = "block";
    gameEl.style.display = "none";
}

function hideHelp() {
    helpEl.style.display = "none";
    gameEl.style.display = "block";
}

function hideFinishHelper(e) {
    if (e.key === "Escape") {
        hideFinish();
    }
}

function hideFinish() {
    finishEl.style.display = "none";
    document.removeEventListener("keyup", hideFinishHelper);
}

function updateScores() {
    ownScoreEl.innerHTML = "You: " + ownScore;
    otherScoreEl.innerHTML = "Opponent: " + otherScore;
}

function updateLogs(newEntry) {
    logs.push(newEntry);
    let entry = document.createElement("div");
    entry.className = "notifications-item";
    entry.innerHTML += newEntry;
    notificationsEl.appendChild(entry);
    notificationsEl.scrollTop = notificationsEl.scrollHeight;
}

async function initGameState(e) {
    gameSpaceOpponentEl.style.display = "grid";
    gameSpaceSelfEl.style.display = "grid";
    deck = e.deck.replace(/\.[a-zA-Z0-9]+$/, '');
    let res = await loadCustom();
    deckDisplayEl.innerHTML = "Deck: " + deck;
    const arraysEqual = (a, b) => a.length === b.length && a.every((val, index) => val === b[index]);
    Object.keys(e.songs).forEach((id) => {
        if (id === playerID) {
            e.songs[id].forEach((song) => {
                gameSpaceSelfEl.appendChild(createCardElement(song));
            })
        } else {
            e.songs[id].forEach((song) => {
                gameSpaceOpponentEl.appendChild(createCardElement(song));
            })
        }
    })
    Object.keys(e.scores).forEach((id) => {
        if (id === playerID) {
            ownScore = e.scores[id];
        } else {
            otherScore = e.scores[id];
        }
    });
    updateScores();
}

function replayRoom() {
    if (nextRoom === "") {
        console.log("Attempting to replay but the next room's code is not found")
        return;
    }
    fetch("/replay-room-rq", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deck: nextDeckName, code: nextRoom })
    })
    .then(response => {
        if (!response.ok) {
            throw new Error('Network response was not ok');
        }
        return response.json()
    })
    .then(data => {
        const regexTest = /^\/multiplayer\?room=[A-Z]{4}$/
        if (!regexTest.test(data.url)) {
            throw new Error('Returned URL not ok');
        }
        window.location.href = data.url;
    })
    .catch((error) => console.error("Error:", error));
}

function toggleChatVisibility(show) {
    if (show === null) {
        show = chatEl.style.display != "block";
    }
    if (show) {
        chatEl.style.display = "block";
        chatDivEl.style.height = "40%";
        chatTextEl.focus();
    } else {
        chatEl.style.display = "none";
        chatDivEl.style.height = "auto";
    }
}

function sendChat() {
    let message = chatTextEl.value;
    chatTextEl.value = "";
    if (message === "") {
        return;
    }

    if (!gameFinished) {
        socket.emit('chat_message', { room: room_key, player_id: playerID, text: message });
    } else {
        confirmChat({ source: playerID, text: message });
    }
}

function confirmChat(chatParams) {
    let newMessage = document.createElement("div");
    newMessage.className = "chat-message ";
    if (chatParams.source === playerID) {
        newMessage.className += "own-message";
        newMessage.innerHTML += `You: ${chatParams.text}`;
    } else {
        newMessage.className += "opponent-message";
        newMessage.innerHTML += `Opponent: ${chatParams.text}`;
    }
    chatHistoryEl.appendChild(newMessage);
    chatHistoryEl.scrollTop = chatHistoryEl.scrollHeight;
}

function addWrappedCanvasText(context, text, x, y, widthLimit, yOffset) {
    let wordArray = text.split(" ")
    let currentLine = "";

    for (let i = 0; i < wordArray.length; i++) {
        let test = currentLine + wordArray[i] + " ";
        let projectedWidth = context.measureText(test).width;

        if (projectedWidth > widthLimit && currentLine != "") {
            context.fillText(currentLine.trim(), x, y);
            currentLine = "";
            i--;
            y += yOffset;
        } else if (projectedWidth > widthLimit && currentLine === "") {
            let half = wordArray[i].length / 2;
            let first = wordArray[i].substring(0, half);
            let second = wordArray[i].substring(half);
            context.fillText(first.trim() + "...", x, y);
            y += yOffset;
            wordArray[i] = second;
            i--;
            currentLine = "";
        } else {
            currentLine = test;
        }
    }
    context.fillText(currentLine.trim(), x, y);
}

function loadPlaylistsList() {
    fetch("/get-playlists")
    .then((response) => response.json())
    .then((data) => {
        data.playlists.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
        data.playlists.forEach((filename) => {
            toggleTextEl.textContent = filename.replace(/\.[a-zA-Z0-9]+$/, '');
            nextDeckName = filename;
            let option = document.createElement("div");
            option.className = "deck-item";
            option.setAttribute("data-val", filename);
            option.textContent = filename.replace(/\.[a-zA-Z0-9]+$/, '');
            option.addEventListener('click', (e) => {
                toggleTextEl.textContent = e.target.getAttribute("data-val").replace(/\.[a-zA-Z0-9]+$/, '');
                nextDeckName = e.target.getAttribute("data-val");
                optionsDropdownEl.style.display = 'none';
                toggleDropdownEl.classList.remove('open');
            })
            option.tabIndex = 0;
            option.addEventListener('keydown', (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    option.click();
                } else if (e.key === " ") {
                    e.preventDefault();
                }   
            })
            option.addEventListener('keyup', (e) => {
                if (e.key === " ") {
                    e.preventDefault();
                    option.click();
                }
        })
            optionsDropdownWrapperEl.appendChild(option);
        });
    })
    .catch((error) => console.error("Error:", error));
}

function addTabs() {
    let buttons = document.getElementsByClassName("custom-button");
    for (let el of buttons) {
        el.tabIndex = 0;
        // problematic right now
        /*el.addEventListener('keydown', (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                el.click();
            } else if (e.key === " ") {
                e.preventDefault();
            }   
        })
        el.addEventListener('keyup', (e) => {
            if (e.key === " ") {
                e.preventDefault();
                el.click();
            }
        })*/
    }
}

volumeEl.addEventListener("change", (e) => {
    gainControl.gain.setTargetAtTime(parseFloat(e.target.value), audioContext.currentTime, 0.1);
})

chatEnterEl.addEventListener("keyup", (e) => {
    event.preventDefault();
    if (event.keyCode === 13) {
        sendChat();
    }
});

chatTextEl.addEventListener("keyup", (e) => {
    event.preventDefault();
    if (event.keyCode === 13) {
        sendChat();
    }
});

document.addEventListener("keyup", (e) => {
    event.preventDefault();
    if (event.key === "Escape") {
        toggleChatVisibility(false);
    }
    if (event.key === "o" || event.key === "O") {
        toggleChatVisibility(true);
    }
});

document.addEventListener("click", (event) => {
    if (!playlistSelectDivEl.contains(event.target)) {
        optionsDropdownEl.style.display = "none";
        toggleDropdownEl.classList.remove('open');
    }
});

toggleDropdownEl.addEventListener("click", () => {
    if (optionsDropdownEl.style.display != "block") {
        optionsDropdownEl.style.display = "block";
        toggleDropdownEl.classList.toggle('open');
        deckFilterEl.focus();
    } else {
        optionsDropdownEl.style.display = "none";
        toggleDropdownEl.classList.remove('open');
    }
})

deckFilterEl.addEventListener("input", (e) => {
    let toMatch = deckFilterEl.value;
    for (let option of optionsDropdownEl.getElementsByClassName("deck-item")) {
        if (option.getAttribute("data-val").toUpperCase().startsWith(toMatch.toUpperCase())) {
            option.style.display = "block";
        } else {
            option.style.display = "none";
        }
    }
})

loadPlaylistsList();
addTabs();