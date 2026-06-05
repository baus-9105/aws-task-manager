// GetTasksFunction — GET /tasks
// Lấy danh sách công việc theo userId từ Cognito JWT claims
// Sử dụng GSI userId-index để query hiệu quả

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION || "ap-southeast-1" });
const docClient = DynamoDBDocumentClient.from(client);

const TABLE_NAME = process.env.TABLE_NAME || "Tasks";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "https://YOUR_CLOUDFRONT_DOMAIN";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,OPTIONS"
};

export const handler = async (event) => {
    console.log("GetTasks invoked:", JSON.stringify(event));

    try {
        // Lấy userId từ Cognito authorizer claims
        const userId = event.requestContext?.authorizer?.claims?.sub;

        if (!userId) {
            return {
                statusCode: 401,
                headers,
                body: JSON.stringify({ message: "Unauthorized: missing user identity" })
            };
        }

        // Query DynamoDB qua GSI userId-index — chỉ lấy tasks của user hiện tại
        const command = new QueryCommand({
            TableName: TABLE_NAME,
            IndexName: "userId-index",
            KeyConditionExpression: "userId = :uid",
            ExpressionAttributeValues: {
                ":uid": userId
            }
        });

        const result = await docClient.send(command);
        console.log(`Query successful. Items found: ${result.Items?.length || 0}`);

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({
                message: "Tasks retrieved successfully",
                tasks: result.Items || []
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
