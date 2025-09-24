import { DurableObject } from "cloudflare:workers";

// Worker
export default {
  async fetch(request, env, ctx) {
	// Expect to receive a WebSocket Upgrade request.
	// If there is one, accept the request and return a WebSocket Response.
	const upgradeHeader = request.headers.get("Upgrade");
	if (!upgradeHeader || upgradeHeader !== "websocket") {
	return new Response("Worker expected Upgrade: websocket", {
		status: 426,
	});
	}

	if (request.method !== "GET") {
	return new Response("Worker expected GET method", {
		status: 400,
	});
	}

	// Since we are hard coding the Durable Object ID by providing the constant name 'foo',
	// all requests to this Worker will be sent to the same Durable Object instance.
	let id = env.ROOM_QUEUE.idFromName("foo");
	let stub = env.ROOM_QUEUE.get(id);

	return stub.fetch(request);
    
  },
};

// Durable Object
export class RoomQueue extends DurableObject {
  // Keeps track of all WebSocket connections
  sessions;
  queue;

  constructor(ctx, env) {
    super(ctx, env);
	this.queue = new Map();
  }

  async fetch(request) {
    // Creates two ends of a WebSocket connection.
    const webSocketPair = new WebSocketPair();
    const [client, server] = Object.values(webSocketPair);
	// console.log("soneone connected");

    // Calling `accept()` tells the runtime that this WebSocket is to begin terminating
    // request within the Durable Object. It has the effect of "accepting" the connection,
    // and allowing the WebSocket to send and receive messages.
    server.accept();

	server.addEventListener("message", (event) => {
      this.onMessage(server, event);
    }, { once: true });

    // If the client closes the connection, the runtime will close the connection too.
    server.addEventListener("close", () => {
      server.close(1000, "Durable Object is closing WebSocket");
    });


    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }


  async onMessage(server, room) {
	room = room.data;
	
	if (this.queue.has(room)) {
	  let partner = this.queue.get(room);
  	  this.queue.delete(room);
	  return this.pairPlayers(server, partner);
	}
	
	this.queue.set(room, server);
	// console.log(this.queue);
	server.addEventListener("close", _ => {if (this.queue.get(room) == server) this.queue.delete(room)});
  }


  async pairPlayers(wsA, wsB) {
    wsA.partner = wsB;
    wsB.partner = wsA;

    wsA.addEventListener("message", this.forwardMove);
    wsB.addEventListener("message", this.forwardMove);

    let colour = Math.random() >= 0.5;
    wsA.colour = colour;
    wsB.colour = (!colour);
    wsA.send(wsA.colour.toString());
    wsB.send(wsB.colour.toString());

    // console.log("players paired");
  }

  async forwardMove(move) {
    // console.log("recieved move", move.data);
    let message = {};
    message.contents = move.data;
    message.origin = move.target.colour;
    message.timestamp = Date.now() / 1000;
    message = JSON.stringify(message);
    // console.log(message);

    move.target.partner.send(message);
    move.target.send(message);
  }

}

