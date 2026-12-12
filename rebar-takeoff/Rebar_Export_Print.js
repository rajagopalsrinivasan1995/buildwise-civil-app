(() => {
  "use strict";

  const app = window.RebarApp = window.RebarApp || {};
  const rowsElement = document.getElementById("takeoff-rows");

  const COLUMNS = app.COLUMNS;
  const PROJECTS_STORAGE_KEY = app.PROJECTS_STORAGE_KEY || "rebar-estimation-projects-v1";
  const getRowResults = (row) => app.getRowResults?.(row) || { lbs: 0, cutLength: "", qty: 0, totalLength: 0 };
  const formatNumber = (val) => app.formatNumber ? app.formatNumber(val) : val;
  const getProjectEstimateId = (proj) => app.getProjectEstimateId?.(proj);
  const formatProjectBidDate = (date) => app.formatProjectBidDate?.(date);
  const saveCurrentProject = () => app.saveCurrentProject?.();
  const findProjectByEstimateId = (id) => app.findProjectByEstimateId?.(id);
  const findProjectById = (id) => app.findProjectById?.(id);
  const renderSavedJobIds = () => app.renderSavedJobIds?.();
  const openProject = (id) => app.openProject?.(id);

  function setToolbarMessage(message) {
    const el = document.getElementById("classic-toolbar-status");
    if (el) el.textContent = message;
  }

      function buildPrintReport() {
        const activeProject = app.activeProject;
        if (!activeProject) {
          setToolbarMessage("Open an estimate before printing.");
          return false;
        }

        const report = document.getElementById("print-report");
        report.replaceChildren();
        const createElement = (tag, className, text) => {
          const element = document.createElement(tag);
          if (className) element.className = className;
          if (text !== undefined) element.textContent = text;
          return element;
        };
        const appendReportField = (container, label, value) => {
          if (!value || value === "—") return;
          const field = createElement("div", "print-report-field");
          field.append(
            createElement("strong", "", label),
            createElement("span", "", value)
          );
          container.append(field);
        };
        const appendSummaryBlock = (container, title, headers, rows) => {
          const block = createElement("section", "print-summary-block");
          block.append(createElement("h2", "", title));
          const table = createElement("table", "print-summary-table");
          const head = document.createElement("thead");
          const headerRow = document.createElement("tr");
          for (const header of headers) headerRow.append(createElement("th", "", header));
          head.append(headerRow);
          table.append(head);
          const body = document.createElement("tbody");
          for (const summaryRow of rows) {
            const row = document.createElement("tr");
            if (!Array.isArray(summaryRow)) row.className = summaryRow.className || "";
            if (!Array.isArray(summaryRow) && summaryRow.colSpan) {
              const cell = createElement("td", "", summaryRow.values[0]);
              cell.colSpan = summaryRow.colSpan;
              row.append(cell);
            } else {
              const values = Array.isArray(summaryRow) ? summaryRow : summaryRow.values;
              for (const value of values) row.append(createElement("td", "", value));
            }
            body.append(row);
          }
          table.append(body);
          block.append(table);
          container.append(block);
        };

        const estimateId = getProjectEstimateId(activeProject);
        const bidDate = formatProjectBidDate(activeProject.bidDate);
        const projectName = activeProject.name || "Untitled project";
        const titleBar = createElement("div", "print-title-bar");
        titleBar.append(
          createElement("strong", "", `${estimateId} — ${projectName}`),
          createElement("span", "", `Bid Date: ${bidDate}`)
        );

        const cover = createElement("section", "print-cover-page");
        cover.append(titleBar);
        cover.append(createElement("h1", "print-report-title", "Rebar Estimate Report"));

        const projectPanel = createElement("div", "print-project-panel");
        const address = [
          activeProject.address1 || activeProject.address,
          activeProject.address2,
          activeProject.address3,
          activeProject.address4,
          activeProject.address5,
          activeProject.city,
          activeProject.state,
          activeProject.zip,
          activeProject.country
        ].filter(Boolean).join(", ");
        const projectFields = [
          ["Project Name", projectName],
          ["Estimate ID", estimateId],
          ["Job ID", activeProject.id],
          ["Client", activeProject.client],
          ["Architect", activeProject.architect],
          ["Engineer", activeProject.engineer],
          ["Address", address],
          ["County", activeProject.county],
          ["Customer ID", activeProject.customerId],
          ["Estimator", window.RebarUserAccount?.getAuthenticatedUser() || "Estimator"],
          ["Status", activeProject.estimateStatus],
          ["Product Line", activeProject.productLine],
          ["Market Category", activeProject.marketCategory],
          ["Bid Time", activeProject.bidTime],
          ["ASAP", activeProject.asap ? "Yes" : ""],
          ["Bid Date", activeProject.bidDate ? bidDate : ""]
        ];
        for (const [label, value] of projectFields) appendReportField(projectPanel, label, value || "");
        cover.append(projectPanel);
        const coverComments = [
          ["Drawings Used for Estimate", activeProject.drawingsUsedForEstimate],
          ["Specifications", activeProject.specifications],
          ["Addenda", activeProject.addenda],
          ["Alternates", activeProject.alternates],
          ["Inclusions", activeProject.inclusions],
          ["Exclusions", activeProject.exclusions],
          ["Assumptions", activeProject.assumptions],
          ["Notes", activeProject.coverNotes]
        ];
        const commentsSection = createElement("section", "print-cover-comments");
        commentsSection.append(createElement("h2", "", "Cover Page Comments"));
        for (const [label, value] of coverComments) {
          const comment = createElement("div", "print-cover-comment");
          comment.append(
            createElement("strong", "", label),
            createElement("p", "", value || "")
          );
          commentsSection.append(comment);
        }
        cover.append(commentsSection);

        const reportRows = Array.from(rowsElement.children).filter(row =>
          row.classList.contains("description-row")
          || Array.from(row.querySelectorAll("[data-field]"))
            .some(input => input.dataset.field !== "mult" && input.value.trim())
        );
        const segmentTotals = new Map();
        let totalWeight = 0;
        let totalLength = 0;
        for (const row of reportRows) {
          if (row.classList.contains("description-row")) continue;
          const result = getRowResults(row);
          const segment = row.querySelector('[data-field="segment"]').value.trim() || "Unassigned";
          const subsegment = row.querySelector('[data-field="subsegment"]').value.trim();
          const segmentTotal = segmentTotals.get(segment) || { weight: 0, subsegments: new Map() };
          segmentTotal.weight += result.lbs;
          if (subsegment) {
            segmentTotal.subsegments.set(
              subsegment,
              (segmentTotal.subsegments.get(subsegment) || 0) + result.lbs
            );
          }
          segmentTotals.set(segment, segmentTotal);
          totalWeight += result.lbs;
          totalLength += result.totalLength;
        }

        const summaries = createElement("div", "print-report-summaries");
        const reportWeightFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
        const segmentRows = [{
          className: "print-summary-included",
          colSpan: 2,
          values: ["Included Segments:"]
        }];
        if (!segmentTotals.size) {
          segmentRows.push({ className: "print-summary-empty", values: ["No takeoff rows", "0"] });
        }
        for (const [name, values] of segmentTotals) {
          segmentRows.push({
            className: "print-summary-group",
            values: [name, reportWeightFormat.format(values.weight)]
          });
          for (const [subsegment, weight] of values.subsegments) {
            segmentRows.push({
              className: "print-summary-subsegment",
              values: [subsegment, reportWeightFormat.format(weight)]
            });
          }
        }
        appendSummaryBlock(summaries, "Segment Summary", ["Segment", `Rebar Wgt (${app.WEIGHT_UNIT})`], segmentRows);
        cover.append(summaries);
        report.append(cover);

        const detailSection = createElement("section", "print-detail-page");
        detailSection.append(createElement("h2", "", "Detailed Takeoff"));
        const columnDefinitions = [
          ["line", "Line"], ["function", "Function"], ["grd", "Grd"], ["qty", "Qty"],
          ["span", `Span (${app.LENGTH_UNIT})`], ["spcg", `Spcg (${app.LENGTH_UNIT})`], ["mult", "Mult"], ["size", "Size"],
          ["cls", "Cls"], ["placing", "Placing"],
          ...["L1", "L2", "L3", "L4", "L5"].map(field => [field, `${field} (${app.LENGTH_UNIT})`]),
          ["totalLength", `Total Length (${app.LENGTH_UNIT})`], ["lbs", `Weight (${app.WEIGHT_UNIT})`]
        ];
        const detailTable = createElement("table", "print-takeoff-table");
        const tableHead = document.createElement("thead");
        const reportHeaderRow = document.createElement("tr");
        const reportHeader = document.createElement("th");
        reportHeader.colSpan = columnDefinitions.length;
        reportHeader.className = "print-detail-running-row";
        const reportHeaderContent = createElement("div", "");
        reportHeaderContent.append(
          createElement("strong", "", `${estimateId} — ${projectName}`),
          createElement("span", "", `Bid Date: ${bidDate}`)
        );
        reportHeader.append(reportHeaderContent);
        reportHeaderRow.append(reportHeader);
        tableHead.append(reportHeaderRow);
        const tableHeaderRow = document.createElement("tr");
        for (const [, label] of columnDefinitions) tableHeaderRow.append(createElement("th", "", label));
        tableHead.append(tableHeaderRow);
        detailTable.append(tableHead);
        const tableBody = document.createElement("tbody");
        const segmentGroups = new Map();
        for (const row of reportRows) {
          const segmentName = row.querySelector('[data-field="segment"]').value.trim() || "Unassigned";
          const subsegmentName = row.querySelector('[data-field="subsegment"]').value.trim();
          if (!segmentGroups.has(segmentName)) segmentGroups.set(segmentName, new Map());
          const subsegmentGroups = segmentGroups.get(segmentName);
          if (!subsegmentGroups.has(subsegmentName)) subsegmentGroups.set(subsegmentName, []);
          subsegmentGroups.get(subsegmentName).push(row);
        }
        const appendGroupHeading = (className, label) => {
          const headingRow = document.createElement("tr");
          const headingCell = createElement("th", className, label);
          headingCell.colSpan = columnDefinitions.length;
          headingRow.append(headingCell);
          tableBody.append(headingRow);
        };
        for (const [segmentName, subsegmentGroups] of segmentGroups) {
          appendGroupHeading("print-segment-heading", `Segment: ${segmentName}`);
          for (const [subsegmentName, rows] of subsegmentGroups) {
            if (subsegmentName) appendGroupHeading("print-subsegment-heading", `Subsegment: ${subsegmentName}`);
            for (const row of rows) {
              const tableRow = document.createElement("tr");
              const lineNumber = row.querySelector('[data-output="line"]').textContent;
              if (row.classList.contains("description-row")) {
                const descriptionCell = createElement(
                  "td",
                  "print-description",
                  row.querySelector("[data-description]").value || "Description"
                );
                descriptionCell.colSpan = columnDefinitions.length;
                tableRow.append(descriptionCell);
              } else {
                const result = getRowResults(row);
                for (const [field] of columnDefinitions) {
                  let value;
                  if (field === "line") value = lineNumber;
                  else if (field === "qty") {
                    value = row.querySelector('[data-field="qty"]').value || formatNumber(result.calculatedQty, 0);
                  } else if (field === "totalLength") value = formatNumber(result.totalLength);
                  else if (field === "lbs") value = formatNumber(result.lbs);
                  else value = row.querySelector(`[data-field="${field}"]`)?.value || "";
                  tableRow.append(createElement("td", "", value));
                }
              }
              tableBody.append(tableRow);
            }
          }
        }
        if (!reportRows.length) {
          const emptyRow = document.createElement("tr");
          const emptyCell = createElement("td", "", "No takeoff rows have been entered.");
          emptyCell.colSpan = columnDefinitions.length;
          emptyRow.append(emptyCell);
          tableBody.append(emptyRow);
        }
        detailTable.append(tableBody);
        const tableFooter = document.createElement("tfoot");
        const totalRow = document.createElement("tr");
        const totalLabel = createElement("th", "", "Total");
        totalLabel.colSpan = columnDefinitions.length - 2;
        totalRow.append(
          totalLabel,
          createElement("th", "", formatNumber(totalLength)),
          createElement("th", "", formatNumber(totalWeight))
        );
        tableFooter.append(totalRow);
        detailTable.append(tableFooter);
        detailSection.append(detailTable);
        report.append(detailSection);
        return true;
      }

      const mobile = window.frameElement ? window.parent.BuildwiseMobile : undefined;

      function printEstimateReport() {
        if (!buildPrintReport()) return;
        void printTakeoff("report-printing");
      }

      async function printTakeoff(mode) {
        const clearMode = () => { if (mode) document.body.classList.remove(mode); };
        if (mode) document.body.classList.add(mode);
        if (!mobile) {
          if (mode) window.addEventListener("afterprint", clearMode, { once: true });
          window.print();
          return;
        }
        try {
          await mobile.printPage(document.title, document);
        } catch (error) {
          setToolbarMessage(`Could not print the takeoff: ${error.message}`);
        } finally {
          clearMode();
        }
      }
      app.printTakeoff = printTakeoff;

      async function downloadExport(blob, filename) {
        if (mobile) {
          try {
            await mobile.shareFile(blob, filename);
            return true;
          } catch (error) {
            setToolbarMessage(`Could not share the export: ${error.message}`);
            return false;
          }
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        return true;
      }

      function csvCell(value) {
        const text = String(value ?? "");
        return `"${text.replaceAll('"', '""')}"`;
      }

      function exportCsv() {
        const exportColumns = COLUMNS.filter(([field]) => field !== "action");
        exportColumns.splice(2, 0, ["description", "Description"]);
        const headings = exportColumns.map(([, label]) => label);
        const records = [headings];
        for (const [index, tr] of Array.from(rowsElement.querySelectorAll("tr")).entries()) {
          const result = getRowResults(tr);
          records.push(exportColumns.map(([field]) => {
            if (field === "line") return index + 1;
            if (field === "description") return tr.querySelector("[data-description]").value;
            if (field === "qty") return result.qty || "";
            if (field === "totalLength") return result.cutLength || "";
            if (field === "lbs") return result.lbs || "";
            return tr.querySelector(`[data-field="${field}"]`)?.value || "";
          }));
        }
        const content = "\uFEFF" + records.map(record => record.map(csvCell).join(",")).join("\r\n");
        void downloadExport(new Blob([content], { type: "text/csv;charset=utf-8" }), "rebar-estimation-takeoff.csv");
      }

      function setToolbarMessage(message) {
        document.getElementById("classic-toolbar-status").textContent = message;
      }

      async function exportEstimateJson() {
        const activeProject = app.activeProject;
        if (!saveCurrentProject()) return;
        const content = JSON.stringify({ standard: app.STANDARD, project: activeProject }, null, 2);
        if (await downloadExport(new Blob([content], { type: "application/json" }), `${getProjectEstimateId(activeProject)}.json`)) {
          if (!mobile) setToolbarMessage("Estimate backup exported.");
        }
      }

      function importEstimateFile(file) {
        const reader = new FileReader();
        reader.addEventListener("load", () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            const source = parsed && typeof parsed === "object" && parsed.project
              ? parsed.project
              : parsed;
            const fileStandard = parsed && typeof parsed === "object"
              ? parsed.standard || source.standard
              : null;
            if (!source || typeof source !== "object" || Array.isArray(source)
              || typeof source.name !== "string" || !Array.isArray(source.rows)
              || source.rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
              throw new Error("The selected file is not a valid Rebar Takeoff estimate backup.");
            }
            if (fileStandard && fileStandard !== app.STANDARD) {
              throw new Error(`This backup uses ${fileStandard} units. Open the matching BBS standard before importing it.`);
            }
            if (!fileStandard && app.IS_INDIA) {
              throw new Error("This older backup has no standard metadata. Open US standard to import it safely.");
            }
            const suggestedId = typeof source.estimateId === "string" && source.estimateId.trim()
              ? source.estimateId.trim()
              : typeof source.id === "string" ? source.id : "";
            const estimateId = window.prompt("Enter an Estimate ID for the imported project:", suggestedId);
            if (estimateId === null) return;
            const normalizedId = estimateId.trim();
            if (!normalizedId) throw new Error("Estimate ID cannot be empty.");
            if (findProjectByEstimateId(normalizedId) || findProjectById(normalizedId)) {
              throw new Error(`Estimate ID "${normalizedId}" is already in use.`);
            }
            const importedProject = {
              ...source,
              id: normalizedId,
              estimateId: normalizedId,
              client: typeof source.client === "string" ? source.client : "",
              rows: JSON.parse(JSON.stringify(source.rows)),
              segments: Array.isArray(source.segments) ? JSON.parse(JSON.stringify(source.segments)) : []
            };
            const updatedProjects = [...(app.projects || []), importedProject];
            localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(updatedProjects));
            app.projects = updatedProjects;
            app.selectedProjectId = importedProject.id;
            renderSavedJobIds();
            openProject(importedProject.id);
            setToolbarMessage(`Imported estimate "${normalizedId}".`);
          } catch (error) {
            setToolbarMessage(`Import failed: ${error.message}`);
          }
        });
        reader.addEventListener("error", () => {
          setToolbarMessage(`Import failed: ${reader.error?.message || "Could not read the selected file."}`);
        });
        reader.readAsText(file);
      }


  document.getElementById("export-csv")?.addEventListener("click", exportCsv);
  document.getElementById("print-page")?.addEventListener("click", () => void printTakeoff());

  app.buildPrintReport = buildPrintReport;
  app.printEstimateReport = printEstimateReport;
  app.csvCell = csvCell;
  app.exportCsv = exportCsv;
  app.setToolbarMessage = setToolbarMessage;
  app.exportEstimateJson = exportEstimateJson;
  app.importEstimateFile = importEstimateFile;
})();
