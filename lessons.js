// Edit this file to change lesson content. Each lesson: id (number, never reuse), title, mins, html.
window.LESSONS = [
{id:1,title:"Business first, tools second",mins:10,html:`
<p>Most Power BI beginners open the tool and start drawing charts. Professionals first understand the business. Our flow is:</p>
<div class="callout"><b>Business problem &rarr; Business questions &rarr; Business rules &rarr; KPIs &rarr; Data &rarr; Power BI &rarr; Insights &rarr; Decisions</b></div>
<h3>Why it matters</h3>
<ul><li>A dashboard that does not answer a business question is decoration.</li>
<li>Two people can define "profit" differently. A written business rule removes the argument.</li>
<li>The real output of Power BI is a better decision, not a report.</li></ul>
<h3>Think about it</h3><p>Your manager says: "We need a sales dashboard." What are the first three questions you would ask?</p>`},
{id:2,title:"Industries and their KPIs",mins:15,html:`
<p>Every industry asks a different core question. Learn the question first and the KPIs follow.</p>
<div class="scroll"><table><tr><th>Industry</th><th>Core question</th><th>Typical KPIs</th></tr>
<tr><td>Manufacturing</td><td>Are we producing efficiently?</td><td>Output, machine utilization, downtime, quality, OEE</td></tr>
<tr><td>Retail / E-commerce</td><td>What drives revenue and profit?</td><td>Sales, revenue, margin, returns, product performance</td></tr>
<tr><td>Healthcare</td><td>Are patients served efficiently?</td><td>Admissions, bed occupancy, waiting time</td></tr>
<tr><td>Banking / Finance</td><td>Are we financially healthy?</td><td>Revenue, expenses, cash flow, receivables</td></tr>
<tr><td>Logistics</td><td>Do we deliver on time at the right cost?</td><td>On-time delivery, freight cost, order fulfilment</td></tr>
<tr><td>HR</td><td>Do we manage our workforce well?</td><td>Headcount, attrition, attendance, hiring</td></tr></table></div>
<div class="callout"><b>Try it:</b> A retailer's sales are up but profit is down. Which KPIs would you check first?</div>`},
{id:3,title:"Departments and audiences",mins:10,html:`
<p>Inside one company, each department needs a different report.</p>
<ul><li><b>Sales:</b> Sales Performance</li><li><b>Finance:</b> Profit &amp; Loss</li><li><b>HR:</b> Workforce Analytics</li><li><b>Procurement:</b> Purchase Analysis</li><li><b>Production:</b> OEE Dashboard</li><li><b>Inventory:</b> Stock Ageing</li><li><b>Marketing:</b> Campaign ROI</li><li><b>Operations:</b> Productivity</li><li><b>Customer Service:</b> Complaint and SLA</li></ul>
<h3>Know your audience</h3>
<ul><li><b>Executive:</b> a few KPIs, trends, exceptions.</li><li><b>Manager:</b> KPIs plus drill-down by team and product.</li><li><b>Analyst:</b> detail, filters, export.</li></ul>
<div class="callout"><b>Activity:</b> Pick two departments. Write one decision each of them needs to make this month.</div>`},
{id:4,title:"The 10-step requirement framework",mins:10,html:`
<ol><li><b>Business objective</b> &mdash; what goal must the report help reach?</li>
<li><b>Target audience</b> &mdash; who reads it and how often?</li>
<li><b>Business questions</b> &mdash; what decisions need answers?</li>
<li><b>KPIs and metrics</b> &mdash; which measurable numbers?</li>
<li><b>Business rules</b> &mdash; exactly how is each KPI calculated?</li>
<li><b>Data sources</b> &mdash; where is the data and who owns it?</li>
<li><b>Dimensions and filters</b> &mdash; how will users slice it?</li>
<li><b>Reporting frequency</b> &mdash; how fresh must it be?</li>
<li><b>Security and access</b> &mdash; who may see what?</li>
<li><b>Expected output</b> &mdash; what will the finished report look like?</li></ol>
<div class="callout"><b>Biggest mistake to avoid:</b> starting visuals before you understand the business.</div>`},
{id:5,title:"Client simulation: the manufacturing case",mins:15,html:`
<p>A client says: <i>"We have multiple Excel reports, but management cannot easily identify production inefficiencies."</i></p>
<p>Work through these seven challenges on paper before checking with your trainer:</p>
<ol><li>What is the real business problem?</li><li>Which departments are involved?</li><li>What five questions will you ask the client?</li><li>Which KPIs will the dashboard show?</li><li>What data do you need?</li><li>Who will use the dashboard?</li><li>What decisions will it support?</li></ol>`},
{id:6,title:"Homework: one-page requirement document",mins:5,html:`
<p>Choose one industry and write a one-page requirement document using the 10-step framework.</p>
<ul><li>Business objective and target audience</li><li>Five business questions</li><li>Five KPIs, each with a calculation rule</li><li>Required data sources and owners</li><li>Filters and expected dashboard output</li></ul>
<p>Do not open Power BI yet. Upload your document on the Homework page before the next session.</p>
<p><a class="btn" href="#/homework">Go to Homework</a> <a class="btn sec" href="PowerBI_Business_First_Student_Handout.pdf" target="_blank">Download the session slides (PDF)</a></p>`}
];
