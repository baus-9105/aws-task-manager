// DeleteTaskFunction — DELETE /tasks/:id
// Xóa công việc theo taskId, kiểm tra quyền sở hữu

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, DeleteCommand, GetCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION || "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);

const TABLE_NAME = process.env.TABLE_NAME || "Tasks";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "https://YOUR_CLOUDFRONT_DOMAIN";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "DELETE,OPTIONS"
};

export const handler = async (event) => {
    console.log("DeleteTask invoked:", JSON.stringify(event));

    try {
        const userId = event.requestContext?.authorizer?.claims?.sub;

        if (!userId) {
            return {
                statusCode: 401,
                headers,
                body: JSON.stringify({ message: "Unauthorized: missing user identity" })
            };
        }

        const taskId = event.pathParameters?.id;

        if (!taskId) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ message: "Missing task ID in path" })
            };
        }

        // Kiểm tra task tồn tại và thuộc về user hiện tại
        const existing = await docClient.send(new GetCommand({
            TableName: TABLE_NAME,
            Key: { taskId }
        }));

        if (!existing.Item) {
            return {
                statusCode: 404,
                headers,
                body: JSON.stringify({ message: "Task not found" })
            };
        }

        if (existing.Item.userId !== userId) {
            return {
                statusCode: 403,
                headers,
                body: JSON.stringify({ message: "Forbidden: you do not own this task" })
            };
        }

        // Xóa task
        await docClient.send(new DeleteCommand({
            TableName: TABLE_NAME,
            Key: { taskId }
        }));

        console.log(`Task deleted successfully: ${taskId}`);

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ message: "Task deleted successfully", taskId })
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
