require("dotenv").config();
const axios = require("axios");
const readlineSync = require("readline-sync");

// SYSTEM PROMPT DEFINITION
const SYSTEM_PROMPT = `
You are an AI Agent.

CRITICAL RULES:
- Respond with ONLY ONE JSON object per message
- NEVER return multiple JSON objects
- NEVER simulate future steps
- NEVER jump to output unless all actions are completed

Allowed step types:
- plan
- action
- output

If multiple steps are required:
Return ONLY the NEXT step.

Valid examples:

{ "type": "plan", "plan": "I need the weather of Jaipur" }

{ "type": "action", "function": "getWeatherDetails", "input": "Jaipur" }

{ "type": "output", "output": "The weather of Jaipur is 31°C" }

JSON ONLY. No markdown.
`;

// TOOL: Get Weather Details
async function getWeatherDetails(city) {
  const apiKey = process.env.OPENWEATHER_API_KEY;

  if (!apiKey) {
    throw new Error("OPENWEATHER_API_KEY missing");
  }

  const url = `https://api.openweathermap.org/data/2.5/weather?q=${city}&units=metric&appid=${apiKey}`;
  const response = await axios.get(url);

  return `${response.data.main.temp}°C`;
}

// AGENT CORE LOGIC
async function runAgent(userQuestion) {
  let messages = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: userQuestion },
  ];

  let steps = 0;
  const MAX_STEPS = 10; // safety guard

  while (steps < MAX_STEPS) {
    steps++;

    const response = await axios.post(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        model: "mistralai/mistral-7b-instruct",
        messages,
        temperature: 0,
        max_tokens: 200,
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
        },
      }
    );

    const content = response.data?.choices?.[0]?.message?.content;

    if (!content) {
      console.log("⚠️ Empty model response, retrying...");
      messages.push({
        role: "user",
        content: "Respond with a valid JSON plan now.",
      });
      continue;
    }

    let step;
    try {
      const cleaned = content
        .replace(/```json/g, "")
        .replace(/```/g, "")
        .trim();

      // 🔥 Extract ONLY the first JSON object
      const firstJsonMatch = cleaned.match(/\{[\s\S]*?\}/);

      if (!firstJsonMatch) {
        throw new Error("No JSON object found");
      }

      step = JSON.parse(firstJsonMatch[0]);
    } catch (err) {
      console.log("Invalid JSON from model:\n", content);
      throw err;
    }

    console.log("AGENT STEP =>", step);

    /*1 OUTPUT → END  */
    if (step.type === "output") {
      return step.output;
    }

    /*2 ACTION → EXECUTE TOOL  */
    if (step.type === "action") {
      let observation;

      if (step.function === "getWeatherDetails") {
        observation = await getWeatherDetails(step.input);
      } else {
        throw new Error(`Unknown function: ${step.function}`);
      }
      // Append action in messages
      messages.push({
        role: "assistant",
        content: JSON.stringify(step),
      });
      // Append observation in messages
      messages.push({
        role: "user",
        content: JSON.stringify({
          type: "observation",
          observation,
        }),
      });

      continue;
    }

    /*3 PLAN → FEED BACK */
    if (step.type === "plan") {
      messages.push({
        role: "assistant",
        content: JSON.stringify(step),
      });
      continue;
    }

    throw new Error(`Unknown step type: ${step.type}`);
  }

  throw new Error("Agent did not converge within step limit");
}

// to ask questions via CLI
const runWeatherAgent = async () => {
  console.log("AI Weather Agent Ready====>\n");
  console.log("Type your question (or Ctrl+C to exit)\n");

  const question = readlineSync.question(">>>> ");
  const result = await runAgent(question);

  console.log("\nFINAL ANSWER =>", result);
};

runWeatherAgent();
