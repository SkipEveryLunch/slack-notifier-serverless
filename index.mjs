// index.mjs

// 環境変数から Slack Webhook URL を取得
function getSlackWebhookUrl() {
  const url = process.env.SLACK_WEBHOOK_URL;

  if (!url) {
    throw new Error("SLACK_WEBHOOK_URL environment variable is not set");
  }

  return url;
}

// Slack にメッセージ送信
async function sendToSlack(webhookUrl, text) {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error("Failed to send message to Slack:", res.status, body);
    throw new Error(`Slack webhook error: ${res.status}`);
  }
}

// CodeBuild イベントの処理
function handleCodeBuildEvent(detail) {
  const projectName = detail["project-name"];
  const buildStatus = detail["build-status"];
  const buildId = detail["build-id"];
  const additionalInfo = detail["additional-information"] || {};
  const logs = additionalInfo["logs"] || {};
  const cloudWatchLogsUrl = logs["deep-link"];
  const environment = process.env.ENVIRONMENT || "unknown";

  console.log(`[CodeBuild] Project: ${projectName}, Status: ${buildStatus}`);

  const textLines = [
    `🔨 *CodeBuild* result [${environment.toUpperCase()}]:`,
    `• Project: *${projectName}*`,
    `• Status: *${buildStatus}*`,
  ];

  if (buildId) {
    textLines.push(`• Build ID: \`${buildId}\``);
  }

  if (cloudWatchLogsUrl) {
    textLines.push(`• Logs: ${cloudWatchLogsUrl}`);
  }

  return {
    text: textLines.join("\n"),
    metadata: { project: projectName, status: buildStatus },
  };
}

// CodePipeline イベントの処理
function handleCodePipelineEvent(detail) {
  const pipeline = detail.pipeline;
  const state = detail.state;
  const executionId = detail["execution-id"];
  const region = detail.region || process.env.AWS_REGION || "ap-southeast-2";
  const environment = process.env.ENVIRONMENT || "unknown";

  console.log(`[CodePipeline] Pipeline: ${pipeline}, State: ${state}`);

  // CodePipeline のコンソールリンクを生成
  const pipelineUrl = `https://console.aws.amazon.com/codesuite/codepipeline/pipelines/${pipeline}/view?region=${region}`;

  const textLines = [
    `🚀 *CodePipeline* result [${environment.toUpperCase()}]:`,
    `• Pipeline: *${pipeline}*`,
    `• State: *${state}*`,
  ];

  if (executionId) {
    textLines.push(`• Execution ID: \`${executionId}\``);
  }

  textLines.push(`• Console: ${pipelineUrl}`);

  return {
    text: textLines.join("\n"),
    metadata: { pipeline, state },
  };
}

export const handler = async (event, context) => {
  console.log("=== Event from EventBridge ===");
  console.log(JSON.stringify(event, null, 2));

  const source = event.source;
  const detailType = event["detail-type"];
  const detail = event.detail || {};

  let result;

  // イベントソースに応じて処理を分岐
  if (source === "aws.codebuild" && detailType === "CodeBuild Build State Change") {
    result = handleCodeBuildEvent(detail);
  } else if (
    source === "aws.codepipeline" &&
    detailType === "CodePipeline Pipeline Execution State Change"
  ) {
    result = handleCodePipelineEvent(detail);
  } else {
    console.error(`Unknown event source: ${source}, detail-type: ${detailType}`);
    throw new Error(`Unsupported event source: ${source}`);
  }

  const webhookUrl = getSlackWebhookUrl();
  await sendToSlack(webhookUrl, result.text);

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: "ok",
      source,
      ...result.metadata,
    }),
  };
};
