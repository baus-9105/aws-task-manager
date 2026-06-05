// CreateTaskFunction — POST /tasks
// Tạo công việc mới trong DynamoDB với UUID và timestamp

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";

const client = new DynamoDBClient({ region: process.env.AWS_REGION || "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);

const TABLE_NAME = process.env.TABLE_NAME || "Tasks";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "https://YOUR_CLOUDFRONT_DOMAIN";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "POST,OPTIONS"
};

const VALID_PRIORITIES = ["low", "medium", "high"];

export const handler = async (event) => {
    console.log("CreateTask invoked:", JSON.stringify(event));

    try {
        const userId = event.requestContext?.authorizer?.claims?.sub;

        if (!userId) {
            return {
                statusCode: 401,
                headers,
                body: JSON.stringify({ message: "Unauthorized: missing user identity" })
            };
        }

        // Parse và validate request body
        let body;
        try {
            body = JSON.parse(event.body);
        } catch {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ message: "Invalid JSON in request body" })
            };
        }

        // Validation — title là trường bắt buộc
        if (!body.title || body.title.trim() === "") {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ message: "Missing required field: title" })
            };
        }

        // Validate priority nếu được cung cấp
        if (body.priority && !VALID_PRIORITIES.includes(body.priority)) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({
                    message: `Invalid priority. Must be one of: ${VALID_PRIORITIES.join(", ")}`
                })
            };
        }

        const task = {
            taskId: randomUUID(),
            userId: userId,
            title: body.title.trim(),
            description: body.description?.trim() || "",
            priority: body.priority || "medium",
            dueDate: body.dueDate || "",
            status: "pending",
            createdAt: new Date().toISOString()
        };

        await docClient.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: task
        }));

        console.log(`Task created successfully: ${task.taskId}`);

        return {
            statusCode: 201,
            headers,
            body: JSON.stringify({ message: "Task created successfully", task })
        };
    } catch (error) {
        console.error("ERROR:", error);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ message: "Internal server error", error: error.message })
        };
    }
};
