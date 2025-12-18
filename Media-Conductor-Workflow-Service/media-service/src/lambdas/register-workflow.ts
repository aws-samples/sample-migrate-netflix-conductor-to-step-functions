import axios from 'axios';
import * as fs from 'fs';

const CONDUCTOR_URL = process.env.CONDUCTOR_URL!;

export const handler = async () => {
  const workflow = JSON.parse(fs.readFileSync('/var/task/conductor-workflow.json', 'utf8'));
  
  await axios.post(`${CONDUCTOR_URL}/api/metadata/workflow`, workflow);
  
  return { statusCode: 200, body: 'Workflow registered' };
};
