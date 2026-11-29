import http from "node:http";
import {
	gunzipSync,
	inflateSync,
	brotliDecompressSync,
	zstdDecompressSync,
} from "node:zlib";

function chunk(response, value) {
	response.write(`data: ${JSON.stringify(value)}\n\n`);
}

function completionChunk(id, delta, finishReason = null) {
	return {
		id,
		object: "chat.completion.chunk",
		created: Math.floor(Date.now() / 1000),
		model: "watchdog-fixture",
		choices: [{ index: 0, delta, finish_reason: finishReason }],
	};
}

function defaultResponsePlan({ requestIndex, slowMs, holdAfterThresholdMs }) {
	const delay =
		requestIndex === 0 && slowMs > 0 ? slowMs + holdAfterThresholdMs : 20;
	return {
		delay,
		halfway:
			requestIndex === 0 && slowMs > 0 ? Math.min(30_000, delay - 10) : 5,
		chunks: [{ content: "working " }, { content: "done" }],
		finishReason: "stop",
	};
}

function streamResponse(response, id, record, plan) {
	const chunks = plan.chunks ?? [{ content: "working " }, { content: "done" }];
	const delay = plan.delay ?? 20;
	const halfway = plan.halfway ?? Math.min(5, Math.max(0, delay - 1));
	const finishReason = plan.finishReason ?? "stop";
	chunk(response, completionChunk(id, { role: "assistant", content: "" }));
	const firstTimer = setTimeout(() => {
		for (const delta of chunks.slice(0, -1))
			chunk(response, completionChunk(id, delta));
	}, halfway);
	const finalTimer = setTimeout(() => {
		const finalDelta = chunks.at(-1) ?? { content: "" };
		chunk(response, completionChunk(id, finalDelta, finishReason));
		response.write("data: [DONE]\n\n");
		response.end();
		record.finishedAt = performance.now();
	}, delay);
	response.on("close", () => {
		if (!response.writableEnded) {
			// The client closed an unfinished stream: an observed abort.
			record.abortedAt = performance.now();
			clearTimeout(firstTimer);
			clearTimeout(finalTimer);
		}
	});
}

export async function startFakeProvider({
	slowMs = 0,
	holdAfterThresholdMs = 3_000,
	responsePlan,
} = {}) {
	const requests = [];
	const sockets = new Set();
	const server = http.createServer((request, response) => {
		if (
			request.method !== "POST" ||
			!request.url?.endsWith("/chat/completions")
		) {
			response.statusCode = 404;
			response.end();
			return;
		}
		const chunksIn = [];
		request.on("data", (part) => chunksIn.push(part));
		request.on("end", () => {
			const startedAt = performance.now();
			const bytes = Buffer.concat(chunksIn);
			const decoder = {
				gzip: gunzipSync,
				deflate: inflateSync,
				br: brotliDecompressSync,
				zstd: zstdDecompressSync,
			}[request.headers["content-encoding"]];
			const parsed = JSON.parse((decoder ? decoder(bytes) : bytes).toString());
			requests.push({ startedAt, body: parsed, finishedAt: undefined });
			const record = requests.at(-1);
			const id = `fixture-${requests.length}`;
			const plan =
				responsePlan?.({
					requestIndex: requests.length - 1,
					request: record,
				}) ??
				defaultResponsePlan({
					requestIndex: requests.length - 1,
					slowMs,
					holdAfterThresholdMs,
				});
			if (plan.httpError) {
				response.writeHead(plan.httpError.status, {
					"content-type": "application/json",
				});
				response.end(
					JSON.stringify({ error: { message: plan.httpError.message } }),
				);
				record.finishedAt = performance.now();
				return;
			}
			response.writeHead(200, {
				"content-type": "text/event-stream",
				"cache-control": "no-cache",
				connection: "keep-alive",
			});
			const send = () => {
				if (!response.destroyed) streamResponse(response, id, record, plan);
			};
			if (plan.release) void plan.release.then(send);
			else send();
		});
	});
	server.on("connection", (socket) => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	return {
		baseUrl: `http://127.0.0.1:${address.port}/v1`,
		requests,
		close: async () => {
			server.closeIdleConnections?.();
			const closed = new Promise((resolve) => server.close(resolve));
			for (const socket of sockets) socket.destroy();
			await closed;
		},
	};
}

const RESULT_FILE_PATTERN =
	/<private_inquiry_result_file>(.*?)<\/private_inquiry_result_file>/gs;
