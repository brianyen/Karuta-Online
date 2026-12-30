from flask import Flask, jsonify, request, send_file, render_template, send_from_directory, request
from flask_socketio import SocketIO, join_room, emit
import os
import json
import random
import base64
from dictionary_helpers import *
from dotenv import load_dotenv

app = Flask(__name__)
load_dotenv()
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'fallback_development_key')

socketio = SocketIO(
  app, 
  async_mode='gevent',
  cors_allowed_origins=[
        "https://karuta-online.onrender.com/",
        "https://karuta-online.onrender.com",
        "http://localhost:5000",  
        "http://127.0.0.1:5000"
    ]
)

room_dict = {
  "rooms": {},
  "players": {},
  "players_sid": {}
}

@socketio.on('connect')
def handle_connect():
  print("User successfully connected.")

@socketio.on('join_game')
def join_game(data):
  try:
    room_key = data.get('room')
    player_id = data.get('player_id')
    if room_key not in room_dict["rooms"]:
      # ATTEMPTING TO JOIN A ROOM THAT DOES NOT EXIST
      emit('room_missing', to=request.sid)
      return
    player_entry = room_dict["players"].get(player_id)
    
    if player_entry and room_key == player_entry["room_code"]:
      # PLAYER EXISTS, REJOINING SAME ROOM 
      join_room(room_key)
      old_sid = player_entry["sid"] # update rev index then update player entry (new SID, status)
      room_dict["players_sid"].pop(old_sid, None)
      room_dict["players_sid"][request.sid] = player_id 
      player_entry["sid"] = request.sid
      player_entry["status"] = PlayerState.CONNECT

      room_entry = room_dict["rooms"][player_entry["room_code"]]
      unready_with_lock(player_entry, room_entry)

      # stuff down here might not be needed. kept for debugging for now mostly
      room_entry = room_dict["rooms"].get(room_key)
      player_info = room_entry["player_info"]
      if player_id not in player_info:
        print(f"JOIN_GAME: player {player_id} seems to be rejoining a room, but they're not in the room's player list")
      emit_room_status_switch(room_dict, room_key) 
    elif player_id in room_dict["players"]:
      # PLAYER EXISTS, MOVED ROOMS W/O DICT UPDATING (hopefully uncommon branch)
      print(f"JOIN_GAME: player {player_id} with same session joined prev room {room_key} w/o dict being updated!")
      old_sid = player_entry["sid"] # remove old entry in rev index
      room_dict["players_sid"].pop(old_sid, None)
      prev_room = player_entry["room_code"]
      print(f"JOIN_GAME: player prev in {prev_room} now joining {room_key}")

      # if in old room, this player was the last one then handle appropriately
      re_emit = False
      with room_dict["rooms"][prev_room]["lock"]:
        player_info = room_dict["rooms"][prev_room]["player_info"]
        if player_id in player_info:
          player_info.remove(player_id)
        else:
          print("JOIN_GAME: i think a player existed but not in the room the dict says they were.... doozy")
        if len(player_info) == 1:
          room_dict["rooms"][prev_room]["status"] = RoomState.GAME_FINISH
          re_emit = True
      if re_emit:
        emit_room_status_switch(room_dict, prev_room)
        
      add_player_to_room(socketio, room_dict, player_id, room_key, request)
    elif player_id not in room_dict["players"]:
      # PLAYER DOES NOT EXIST
      add_player_to_room(socketio, room_dict, player_id, room_key, request)
  except Exception as e:
    print(f"JOIN_GAME: {e}")
    emit('room_missing', to=request.sid)

@socketio.on('leave_room')
def leave_from_room(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  try:
    remove_player_from_room(room_dict, player_id, room_key)
  except Exception as e:
    print(f"LEAVE_FROM_ROOM: {e}")

@socketio.on('disconnect')
def disconnect_room():
  player_id = room_dict["players_sid"].get(request.sid)
  if player_id == None or player_id not in room_dict["players"]:
    print("DISONNECT_ROOM: got disconnection message, but the player doesn't even exist in the first place")
    return
  
  # set player status to disconnect --> set timer
  player_entry = room_dict["players"].get(player_id)
  player_entry["status"] = PlayerState.DISCONNECT
  room_entry = room_dict["rooms"][player_entry["room_code"]]
  print(f"DISCONNECT_ROOM: disconnecting player {player_entry}")
  unready_with_lock(player_entry, room_entry)
  handle_disconnect_timer(socketio, room_dict, player_id, player_entry["room_code"], request.sid)

@socketio.on('player_ready')
def player_ready(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  player_entry = room_dict["players"][player_id]
  room_entry = room_dict["rooms"][room_key]

  print(f"PLAYER_READY: GOT A PLAYER READY FROM PLAYER ID {player_id}")

  emit_song = False
  with room_entry["lock"]:
    if room_entry["status"] != RoomState.LOBBY_2P and room_entry["status"] != RoomState.LOBBY_1P:
      print(f"PLAYER_READY: GOT A PLAYER {player_id} READY BUT ROOM {room_key} IS IN WRONG STATE {room_entry["status"]}")
      return

    if not player_entry["ready"]:
      player_entry["ready"] = True
      room_entry["ready_count"] += 1
      if (room_entry["ready_count"] > 2):
        print("ATTENTION: READY COUNT > 3")


    print(f"PLAYER_READY: READY COUNT IS NOW {room_entry["ready_count"]} AFTER PLAYER {player_id} readied")

    if room_entry["ready_count"] == 2:
      emit_song = True

  if emit_song:
    song_choice(room_dict, player_id, room_key)
  return

@socketio.on('sync_ready')
def sync_ready(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  player_entry = room_dict["players"][player_id]
  room_entry = room_dict["rooms"][room_key]

  start_playing = False
  with room_entry["lock"]:
    if room_entry["status"] != RoomState.STARTED_SYNC:
      print(f"SYNC_READY: GOT A PLAYER {player_id} SYNC BUT ROOM {room_key} IS IN WRONG STATE {room_entry["status"]}")
      return
    
    if not player_entry["sync_ready"]:
      room_entry["sync_count"] += 1
      player_entry["sync_ready"] = True
    if room_entry["sync_count"] == 2:
      room_entry["status"] = RoomState.STARTED_SONG
      room_entry["sync_count"] = 0
      next_song = room_entry["current_song"]
      half_duration = room_entry["metadata"]["durations"][next_song] / 2
      start_time = random.randint(0, round(half_duration))
      start_playing = True

  print(f"SYNC_READY: SYNC COUNT IS NOW {room_entry["sync_count"]} AFTER PLAYER {player_id} got sync")
  if start_playing:
    emit('start_playing', { "song": next_song, "start_time": start_time }, to=room_key)

@socketio.on('player_response')
def player_response(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  room_entry = room_dict["rooms"][room_key]

  class Callback(Enum):
    WAITING = 0
    PASS = 1
    WINNER = 2
    BUFFER = 3
    ERROR = 4

  winner_id = ""
  error_string = ""
  callback = Callback.WAITING

  with room_entry["lock"]:
    if room_entry["status"] != RoomState.STARTED_SONG and (data.get('response_time') >= 0 or (room_entry["status"] != RoomState.STARTED_SYNC)):
      print(f"PLAYER_RESPONSE: DROPPED PLAYER NON-TAPOUT RESPONSE: ROOM IS {room_key}, SONG IS {room_entry["current song"]}, STATE IS {room_entry["status"]}, PLAYER IS {player_id}, RESP TIME IS {data.get('response_time')}")
      return

    response_time = data.get('response_time')
    player_entry = room_dict["players"][player_id]

    other_player_id = [id for id in room_entry["player_info"] if id != player_id][0]
    other_player_entry = room_dict["players"][other_player_id]
    other_response_time = other_player_entry["response_time"]

    player_entry["response_time"] = response_time

    if response_time < 0: # tapped out
      print(f"PLAYER_RESPONSE - TAPOUT: GOT A TAPOUT FOR SONG {room_entry["current_song"]} IN ROOM {room_key} FROM PLAYER {player_id}")
      if other_response_time == -2: # other player tapped out
        callback = Callback.PASS
      elif other_response_time == -1: # still waiting on other player
        return
      elif other_response_time >= 0: # other player got the song
        callback = Callback.WINNER
        winner_id = other_player_id
      else:
        callback = Callback.ERROR
        error_string = "ATTENTION: tracked player response time is negative number besides -1, -2"
    else: # got the card
      print(f"PLAYER_RESPONSE - SUCCESS: GOT A CORRECT RESPONSE FOR SONG {room_entry["current_song"]} IN ROOM {room_key}, TIME IS {response_time}")
      if other_response_time == -2: # other player tapped out
        callback = Callback.WINNER
        winner_id = player_id
      elif other_response_time == -1: # still waiting on other player
        callback = Callback.BUFFER
      elif other_response_time >= 0: # other player got the song
        print(f"PLAYER_RESPONSE - SUCCESS: GOT A CORRECT RESPONSE FOR SONG {room_entry["current_song"]} IN ROOM {room_key}, TIME IS {response_time} FROM {player_id}")
        print(f"PLAYER_RESPONSE - SUCCESS OTHER PLAYER GOT TIME {other_response_time} WITH PLAYER ID {other_player_id}")
        if other_response_time > response_time:
          callback = Callback.WINNER
          winner_id = player_id
        elif other_response_time < response_time:
          callback = Callback.WINNER
          winner_id = other_player_id
        elif other_response_time == response_time:
          callback = Callback.WINNER
          if data.get("own_side"):
            winner_id = player_id
          else:
            winner_id = other_player_id
        else:
          callback = Callback.ERROR
          error_string = "PLAYER_RESPONSE - ERROR: how did we even reach this branch man. response time might be none or something idk"
        print(f"PLAYER_RESPONSE - DONE: DECIDED WINNER IS {winner_id}")
      else:
        callback = Callback.ERROR
        error_string = "PLAYER_RESPONSE - ERROR: tracked player response time is negative number besides -1, -2"

  match callback:
    case Callback.WAITING:
      print("PLAYER_RESPONSE - WAITING???: Waiting callback somehow made it through instead of returning")
      return
    case Callback.PASS:
      pass_song(room_dict, player_id, room_key)
      return
    case Callback.WINNER:
      with room_entry["lock"]:
        print("PLAYER_RESPONSE - WINNER DECIDED: checking if need to send card over:", room_entry["current_song"])
        if room_entry["current_song"] not in room_dict["players"][winner_id]["cards"]:
          room_dict["players"][winner_id]["cards_to_pass"] = 1
        if winner_id == player_id:
          player_entry["song_times"][room_entry["current_song"]] = response_time
          if other_response_time > 0 and (len(player_entry["contested_song"]) < 2 or 
              other_response_time - response_time < player_entry["contested_song"][1]):
            player_entry["contested_song"] = [room_entry["current_song"], other_response_time - response_time]
        else:
          other_player_entry["song_times"][room_entry["current_song"]] = other_response_time
          if response_time > 0 and (len(other_player_entry["contested_song"]) < 2 or 
              response_time - other_response_time < other_player_entry["contested_song"][1]):
            other_player_entry["contested_song"] = [room_entry["current_song"], response_time - other_response_time]
      declare_round_winner(room_dict, winner_id, room_key)
      return
    case Callback.BUFFER:
      handle_card_buffer(socketio, room_dict, player_id, room_key)
      return
    case Callback.ERROR:
      print(error_string)

@socketio.on('player_unready')
def player_unready(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  player_entry = room_dict["players"][player_id]
  room_entry = room_dict["rooms"][room_key]

  print(f"PLAYER_UNREADY: GOT A PLAYER UNREADY FROM PLAYER ID {player_id}")

  with room_entry["lock"]:
    if player_entry["ready"]:
      player_entry["ready"] = False
      room_entry["ready_count"] -= 1
      print(f"PLAYER_UNREADY: READY COUNT IS NOW {room_entry["ready_count"]}")
      if (room_entry["ready_count"] < 0):
        print("PLAYER_UNREADY: ISSUE: READY COUNT IN THE NEGATIVES WHAT DA HELL")
  return

@socketio.on('fault_msg')
def handle_faults(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  room_entry = room_dict["rooms"].get(room_key)

  winner_id = ""
  with room_entry["lock"]:
    fault_status = data.get('fault_status')
    player_entry = room_dict["players"].get(player_id)
    if fault_status > 0:
      player_entry["fault_count"] += fault_status

    if player_entry == None or room_entry == None:
      print(f"HANDLE_FAULTS: got a fault message but either the player {player_entry} or room {room_entry} doesn't exist")
      # hopefully only activates in special cases (game is over, some weird disconnection)
      return

    other_player_id = [id for id in room_entry["player_info"] if id != player_id][0]
    other_player_entry = room_dict["players"][other_player_id]
    other_fault_status = other_player_entry["fault_status"]

    fault_args = { player_id: 0, other_player_id: 0 }

    if other_fault_status == 0:
      player_entry["fault_status"] = fault_status
      return
    else:
      if other_fault_status == -1:
        if fault_status == -1:
          pass
        elif fault_status == 1:
          fault_args[player_id] = 1
          other_player_entry["cards_to_pass"] += 1
          player_entry["cards_left"] += 1
          other_player_entry["cards_left"] -= 1
        elif fault_status == 2:
          fault_args[player_id] = 2
          other_player_entry["cards_to_pass"] += 2
          player_entry["cards_left"] += 2
          other_player_entry["cards_left"] -= 2
        else:
          print("HANDLE_FAULTS: bad fault status 1", fault_status, other_fault_status)
      elif other_fault_status == 1:
        fault_args[other_player_id] = 1
        if fault_status == -1:
          player_entry["cards_left"] -= 1
          player_entry["cards_to_pass"] += 1
          other_player_entry["cards_left"] += 1
        elif fault_status == 1:
          fault_args[player_id] = 1
        elif fault_status == 2:
          fault_args[player_id] = 2
          player_entry["cards_left"] += 1
          other_player_entry["cards_to_pass"] += 1
          other_player_entry["cards_left"] -= 1
        else:
          print("HANDLE_FAULTS: bad fault status 2:", fault_status, other_fault_status)
      elif other_fault_status == 2:
        fault_args[other_player_id] = 2
        if fault_status == -1:
          player_entry["cards_left"] -= 2
          player_entry["cards_to_pass"] += 2
          other_player_entry["cards_left"] += 2
        elif fault_status == 1:
          fault_args[player_id] = 1
          player_entry["cards_to_pass"] += 1
          player_entry["cards_left"] -= 1
          other_player_entry["cards_left"] += 1
        elif fault_status == 2:
          fault_args[player_id] = 2
        else:
          print("HANDLE_FAULTS: bad fault status 3:", fault_status, other_fault_status)
      else:
        print("HANDLE_FAULTS: bad fault status 4:", fault_status, other_fault_status)
  
    if player_entry["cards_left"] <= 0:
      winner_id = player_id
    elif other_player_entry["cards_left"] <= 0:
      winner_id = other_player_id

    while player_entry["cards_to_pass"] > 0 and other_player_entry["cards_to_pass"] > 0:
      player_entry["cards_to_pass"] -= 1
      other_player_entry["cards_to_pass"] -= 1

  print(f"HANDLE_FAULTS PASS: one player is {player_entry["cards_to_pass"]} and other player is {other_player_entry["cards_to_pass"]}")
  if winner_id == "":
    if player_entry["cards_to_pass"] > 0 or other_player_entry["cards_to_pass"] > 0:
      room_entry["status"] = RoomState.PASS_CARDS
    else:
      room_entry["status"] = RoomState.LOBBY_2P
    
    emit('fault_response', {"args": fault_args}, to=room_key)

    emit_room_status_switch(room_dict, room_key)
  else:
    emit('fault_response', {"args": fault_args}, to=room_key)
    declare_game_winner(room_dict, winner_id, room_key)

@socketio.on('pass_done')
def handle_passes(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  room_entry = room_dict["rooms"].get(room_key)

  if (room_entry["status"] != RoomState.PASS_CARDS):
    print(f"HANDLE_PASSES: Got 'pass done' message but not waiting for cards to be passed, room state is {room_entry["status"]}")
  with room_entry["lock"]:
    for id in room_entry["player_info"]:
      room_dict["players"][id]["cards_to_pass"] = 0
      for card in data.get('cards'):
        if id == player_id:
          try:
            room_dict["players"][id]["cards"].remove(card)
          except:
            print(f"HANDLE_PASSES: Player passed card they do not have: {card}")
        else:
          room_dict["players"][id]["cards"].append(card)
    room_entry["status"] = RoomState.LOBBY_2P

  emit('update_passes', {"to_switch": data.get('cards')}, to=room_key)
  emit_room_status_switch(room_dict, room_key)

@socketio.on('chat_message')
def handle_chat_message(data):
  player_id = data.get('player_id')
  room_key = data.get('room')
  message = data.get('text')

  emit('confirm_message', { "text": message, "source": player_id }, to=room_key)

@app.route('/')
def home():
  return render_template("index.html")

@app.route('/practice')
def practice():
  return render_template("practice.html")

@app.route('/multiplayer')
def multiplayer():
  room_code = request.args.get("room")
  if room_code in room_dict["rooms"]: # more later
    return render_template("multiplayer.html", room=room_code)
  return render_template("invalidroom.html")
@app.route('/deckviewer')
def view_decks():
  return render_template("deckviewer.html")

@app.route('/create-room-rq', methods=['POST'])
def create_room():
  try:
    deck_name = request.json.get("deck")
    code = ''.join(random.choices(LETTERS, k=4)).upper()
    while (code in room_dict['rooms']):
      code = ''.join(random.choices(LETTERS, k=4)).upper()

    return init_room(room_dict, code, deck_name)
  except Exception as e:
    print(e)
    return jsonify({"error": str(e)}), 500
  
@app.route('/replay-room-rq', methods=['POST'])
def replay_room():
  try:
    deck_name = request.json.get("deck")
    code = request.json.get("code")
  
    if room_dict["rooms"].get(code) == None:
      return init_room(room_dict, code, deck_name)
    return jsonify({ "url": f"/multiplayer?room={code}"})
  except Exception as e:
    print(e)
    return jsonify({"error": str(e)}), 500

@app.route('/join-room-rq', methods=['POST'])
def join_room_rq():
  try:
    data = request.json
    room_code = data.get("room_code")

    if room_code not in room_dict["rooms"]:
      return jsonify({"url": ""})
    if len(room_dict["rooms"][room_code]["player_info"]) >= 2:
      return jsonify({"url": ""})
    
    return jsonify({"url": f"/multiplayer?room={room_code}"})

  except Exception as e:
    print(e)
    return jsonify({"error": str(e)}), 500

@app.route('/get-playlists', methods=['GET'])
def get_playlists():
  if not os.path.exists("playlists"):
    return jsonify({"playlists": []})
  files = [f for f in os.listdir("playlists") if f.endswith('.json')]
  return jsonify({"playlists": files})

@app.route('/load-playlist', methods=['GET'])
def load_playlist():
  filename = request.args.get("filename")
  if not filename:
    return jsonify({"error": "No filename provided"}), 400
  filepath = os.path.join("playlists", filename)
  if not os.path.exists(filepath):
    return jsonify({"error": "Playlist not found"}), 404
  with open(filepath, "r") as f:
    songs = json.load(f)
  return jsonify({"songs": songs})

@app.route('/get-mapping', methods=['GET'])
def get_custom_mapping():
  filename = request.args.get("filename")
  path = os.path.join(MAPPING_FOLDER, filename)
  
  if os.path.exists(path):
    with open(path, "r") as f:
      return json.load(f)
  return jsonify({"error": "Custom mapping not found"})

@app.route('/get-images', methods=['GET'])
def get_custom_images():
  filename = request.args.get("filename")
  out = {}

  with open(os.path.join(METADATA_FOLDER, filename), 'r') as f:
    data = json.load(f)
    if data.get("hasImages") == None or not data.get("hasImages"):
      return jsonify({"error": "no images"})
    for song_name in data["durations"].keys():
      out[song_name] = os.path.join(BUCKET_URL, IMAGE_FOLDER, filename, quote(song_name) + ".jpg")

  return jsonify(out)

if __name__ == '__main__':
  socketio.run(app, debug=False)

