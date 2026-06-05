// UpdateTaskFunction — PUT /tasks/:id
// Cập nhật công việc theo taskId

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, UpdateCommand, GetCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION || "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);

const TABLE_NAME = process.env.TABLE_NAME || "Tasks";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "https://YOUR_CLOUDFRONT_DOMAIN";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "PUT,OPTIONS"
};

const VALID_PRIORITIES = ["low", "medium", "high"];
const VALID_STATUSES = ["pending", "done"];

export const handler = async (event) => {
    console.log("UpdateTask invoked:", JSON.stringify(event));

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

        // Parse body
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

        // Validate
        if (body.priority && !VALID_PRIORITIES.includes(body.priority)) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({
                    message: `Invalid priority. Must be one of: ${VALID_PRIORITIES.join(", ")}`
                })
            };
        }

        if (body.status && !VALID_STATUSES.includes(body.status)) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({
                    message: `Invalid status. Must be one of: ${VALID_STATUSES.join(", ")}`
                })
            };
        }

        // Cập nhật các trường — giữ nguyên giá trị cũ nếu không cung cấp
        const command = new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { taskId },
            UpdateExpression: "SET #t = :title, description = :desc, priority = :pri, dueDate = :due, #s = :status",
            ExpressionAttributeNames: {
                "#t": "title",
                "#s": "status"
            },
            ExpressionAttributeValues: {
                ":title": body.title?.trim() || existing.Item.title,
                ":desc": body.description?.trim() ?? existing.Item.description,
                ":pri": body.priority || existing.Item.priority,
                ":due": body.dueDate ?? existing.Item.dueDate,
                ":status": body.status || existing.Item.status
            },
            ReturnValues: "ALL_NEW"
        });

        const result = await docClient.send(command);
        console.log(`Task updated successfully: ${taskId}`);

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({
                message: "Task updated successfully",
                task: result.Attributes
            })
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
