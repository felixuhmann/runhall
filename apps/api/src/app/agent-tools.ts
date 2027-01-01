import { delegate } from "../modules/agents/tools/delegate.ts";
import { listAgents } from "../modules/agents/tools/list-agents.ts";
import { remember } from "../modules/agents/tools/remember.ts";
import { tasks } from "../modules/agents/tools/tasks.ts";
import type { PICTURE_TOOLS } from "../modules/computers/browser.text.ts";
import { askToTakeOver } from "../modules/computers/tools/ask-to-take-over.ts";
import { attachFile } from "../modules/computers/tools/attach-file.ts";
import { browserAct } from "../modules/computers/tools/browser-act.ts";
import { browserLook } from "../modules/computers/tools/browser-look.ts";
import { browserOpen } from "../modules/computers/tools/browser-open.ts";
import { browserRead } from "../modules/computers/tools/browser-read.ts";
import { checkCommand } from "../modules/computers/tools/check-command.ts";
import { runCommand } from "../modules/computers/tools/run-command.ts";
import { screenAct } from "../modules/computers/tools/screen-act.ts";
import { screenLook } from "../modules/computers/tools/screen-look.ts";
import { stopCommand } from "../modules/computers/tools/stop-command.ts";
import { changeCustomer } from "../modules/customers/tools/change-customer.ts";
import { createCustomer } from "../modules/customers/tools/create-customer.ts";
import { findCustomers } from "../modules/customers/tools/find-customers.ts";
import { mergeCustomers } from "../modules/customers/tools/merge-customers.ts";
import { readCustomer } from "../modules/customers/tools/read-customer.ts";
import { changeDeal } from "../modules/deals/tools/change-deal.ts";
import { closeDeal } from "../modules/deals/tools/close-deal.ts";
import { createDeal } from "../modules/deals/tools/create-deal.ts";
import { findDeals } from "../modules/deals/tools/find-deals.ts";
import { readDeal } from "../modules/deals/tools/read-deal.ts";
import { readSalesReport } from "../modules/deals/tools/read-sales-report.ts";
import { changeIssue } from "../modules/issues/tools/change-issue.ts";
import { commentOnIssue } from "../modules/issues/tools/comment-on-issue.ts";
import { createIssue } from "../modules/issues/tools/create-issue.ts";
import { createLabel } from "../modules/issues/tools/create-label.ts";
import { findIssues } from "../modules/issues/tools/find-issues.ts";
import { readIssue } from "../modules/issues/tools/read-issue.ts";
import { changeOwnSettings } from "../modules/learning/tools/change-own-settings.ts";
import { changeSkill } from "../modules/learning/tools/change-skill.ts";
import { createSkill } from "../modules/learning/tools/create-skill.ts";
import { editPage } from "../modules/pages/tools/edit-page.ts";
import { readPage } from "../modules/pages/tools/read-page.ts";
import { searchPages } from "../modules/pages/tools/search-pages.ts";
import { writePage } from "../modules/pages/tools/write-page.ts";
import { changeProject } from "../modules/projects/tools/change-project.ts";
import { createProject } from "../modules/projects/tools/create-project.ts";
import { findProjects } from "../modules/projects/tools/find-projects.ts";
import { postUpdate } from "../modules/projects/tools/post-update.ts";
import { readProject } from "../modules/projects/tools/read-project.ts";
import { controlRoutine } from "../modules/routines/tools/control-routine.ts";
import { findRoutines } from "../modules/routines/tools/find-routines.ts";
import { readRoutine } from "../modules/routines/tools/read-routine.ts";
import { saveRoutine } from "../modules/routines/tools/save-routine.ts";
import { suggestRoutine } from "../modules/routines/tools/suggest-routine.ts";
import { askPerson } from "../modules/runs/tools/ask-person.ts";
import { logActivity } from "../modules/sales-activity/tools/log-activity.ts";
import { changeSalesSettings } from "../modules/sales-fields/tools/change-sales-settings.ts";
import { importCustomers } from "../modules/sales-import/tools/import-customers.ts";
import { findSkills } from "../modules/skills/tools/find-skills.ts";
import { loadSkill } from "../modules/skills/tools/load-skill.ts";
import { findThreads } from "../modules/threads/tools/find-threads.ts";
import { flagResult } from "../modules/threads/tools/flag-result.ts";
import { messageThread } from "../modules/threads/tools/message-thread.ts";
import { organizeThread } from "../modules/threads/tools/organize-thread.ts";
import { readStep } from "../modules/threads/tools/read-step.ts";
import { readThread } from "../modules/threads/tools/read-thread.ts";
import { startThread } from "../modules/threads/tools/start-thread.ts";
import type { Family } from "../modules/tools/registry.ts";
import type { ToolSpec } from "../modules/tools/tool.ts";
import { moveToTrash } from "../modules/workspaces/tools/move-to-trash.ts";
import { restore } from "../modules/workspaces/tools/restore.ts";

/** What each area lets an agent do. The order is the one in which a model gets the tools. */
export const toolFamilies: Array<Family> = [
  {
    rule: "on",
    tools: {
      search_pages: searchPages,
      read_page: readPage,
      read_step: readStep,
      // Everyone in a workspace can see and change its issues, projects and objectives, and so can every agent.
      find_issues: findIssues,
      read_issue: readIssue,
      create_issue: createIssue,
      change_issue: changeIssue,
      comment_on_issue: commentOnIssue,
      find_projects: findProjects,
      read_project: readProject,
      create_project: createProject,
      change_project: changeProject,
      post_update: postUpdate,
      find_customers: findCustomers,
      read_customer: readCustomer,
      create_customer: createCustomer,
      change_customer: changeCustomer,
      find_deals: findDeals,
      read_deal: readDeal,
      create_deal: createDeal,
      change_deal: changeDeal,
      log_activity: logActivity,
      read_sales_report: readSalesReport,
      create_label: createLabel,
      list_agents: listAgents,
      delegate,
      tasks,
      write_page: writePage,
      edit_page: editPage,
      remember,
      ask_person: askPerson,
      organize_thread: organizeThread,
      find_threads: findThreads,
      read_thread: readThread,
      message_thread: messageThread,
      start_thread: startThread,
      flag_result: flagResult,
      find_routines: findRoutines,
      read_routine: readRoutine,
      save_routine: saveRoutine,
      control_routine: controlRoutine,
      suggest_routine: suggestRoutine,
      load_skill: loadSkill,
      find_skills: findSkills,
      create_skill: createSkill,
      change_skill: changeSkill,
      change_own_settings: changeOwnSettings,
    },
  },
  {
    rule: "on",
    needsComputer: true,
    tools: {
      run_command: runCommand,
      check_command: checkCommand,
      stop_command: stopCommand,
      attach_file: attachFile,
      ask_to_take_over: askToTakeOver,
      browser_open: browserOpen,
      browser_read: browserRead,
      browser_act: browserAct,
      // Exactly those whose picture the model gets to see.
      ...({
        browser_look: browserLook,
        screen_look: screenLook,
        screen_act: screenAct,
      } satisfies Record<keyof typeof PICTURE_TOOLS, ToolSpec>),
    },
  },
  {
    rule: "ask",
    tools: {
      close_deal: closeDeal,
      move_to_trash: moveToTrash,
      restore,
      change_sales_settings: changeSalesSettings,
      merge_customers: mergeCustomers,
      import_customers: importCustomers,
    },
  },
];
