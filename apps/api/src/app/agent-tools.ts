import { delegate } from "../modules/agents/tools/delegate.ts";
import { listAgents } from "../modules/agents/tools/list-agents.ts";
import { tasks } from "../modules/agents/tools/tasks.ts";
import { browserTools } from "../modules/computers/tools/browser-act.ts";
import { computerTools } from "../modules/computers/tools/run-command.ts";
import { screenTools } from "../modules/computers/tools/screen-act.ts";
import { changeCustomer } from "../modules/customers/tools/change-customer.ts";
import { createCustomer } from "../modules/customers/tools/create-customer.ts";
import { findCustomers } from "../modules/customers/tools/find-customers.ts";
import { mergeCustomers } from "../modules/customers/tools/merge-customers.ts";
import { readCustomer } from "../modules/customers/tools/read-customer.ts";
import { dealTools } from "../modules/deals/tools/change-deal.ts";
import { closingTools } from "../modules/deals/tools/close-deal.ts";
import { salesReportTools } from "../modules/deals/tools/read-sales-report.ts";
import { issueTools } from "../modules/issues/tools/change-issue.ts";
import { labelTools } from "../modules/issues/tools/create-label.ts";
import { learningTools } from "../modules/learning/tools/change-skill.ts";
import { pageTools } from "../modules/pages/tools/search-pages.ts";
import { writingTools } from "../modules/pages/tools/write-page.ts";
import { projectTools } from "../modules/projects/tools/change-project.ts";
import { controlRoutine } from "../modules/routines/tools/control-routine.ts";
import { findRoutines } from "../modules/routines/tools/find-routines.ts";
import { readRoutine } from "../modules/routines/tools/read-routine.ts";
import { saveRoutine } from "../modules/routines/tools/save-routine.ts";
import { peopleTools } from "../modules/runs/tools/ask-person.ts";
import { logActivity } from "../modules/sales-activity/tools/log-activity.ts";
import { changeSalesSettings } from "../modules/sales-fields/tools/change-sales-settings.ts";
import { salesImportTools } from "../modules/sales-import/tools/import-customers.ts";
import { skillTools } from "../modules/skills/tools/load-skill.ts";
import { flagTools } from "../modules/threads/tools/flag-result.ts";
import { threadTools } from "../modules/threads/tools/message-thread.ts";
import { organizeTools } from "../modules/threads/tools/organize-thread.ts";
import type { Family } from "../modules/tools/registry.ts";
import { trashTools } from "../modules/workspaces/tools/move-to-trash.ts";

/** What each area lets an agent do. The order is the one in which a model gets the tools. */
export const toolFamilies: Array<Family> = [
  {
    rule: "on",
    tools: {
      ...pageTools,
      ...issueTools,
      ...projectTools,
      find_customers: findCustomers,
      read_customer: readCustomer,
      create_customer: createCustomer,
      change_customer: changeCustomer,
      ...dealTools,
      log_activity: logActivity,
      ...salesReportTools,
      ...labelTools,
      list_agents: listAgents,
      delegate,
      tasks,
      ...writingTools,
      ...peopleTools,
      ...organizeTools,
      ...threadTools,
      ...flagTools,
      find_routines: findRoutines,
      read_routine: readRoutine,
      save_routine: saveRoutine,
      control_routine: controlRoutine,
      ...skillTools,
      ...learningTools,
    },
  },
  {
    rule: "on",
    needsComputer: true,
    tools: { ...computerTools, ...browserTools, ...screenTools },
  },
  {
    rule: "ask",
    tools: {
      ...closingTools,
      ...trashTools,
      change_sales_settings: changeSalesSettings,
      merge_customers: mergeCustomers,
      ...salesImportTools,
    },
  },
];
