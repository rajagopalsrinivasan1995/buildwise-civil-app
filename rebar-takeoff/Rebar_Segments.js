(() => {
  "use strict";

  const app = window.RebarApp = window.RebarApp || {};

  function normalizeProjectSegments(segments) {
    if (segments === undefined) return [];
    if (!Array.isArray(segments)) throw new Error("Saved segments have an unexpected format.");
    return segments.map(segment => {
      if (!segment || typeof segment.id !== "string" || typeof segment.name !== "string"
        || !Array.isArray(segment.subsegments)) {
        throw new Error("A saved segment is invalid.");
      }
      return {
        id: segment.id,
        name: segment.name,
        subsegments: segment.subsegments.map(subsegment => {
          if (!subsegment || typeof subsegment.id !== "string" || typeof subsegment.name !== "string") {
            throw new Error("A saved subsegment is invalid.");
          }
          return { id: subsegment.id, name: subsegment.name };
        })
      };
    });
  }

  function createSegmentSelect(field, value, options) {
    const select = document.createElement("select");
    select.dataset.field = field;
    select.setAttribute("aria-label", field === "segment" ? "Segment" : "Subsegment");
    const emptyOption = document.createElement("option");
    emptyOption.value = "";
    emptyOption.textContent = field === "segment" ? "Select segment" : "Select subsegment";
    select.append(emptyOption);
    for (const optionValue of options) {
      const option = document.createElement("option");
      option.value = optionValue;
      option.textContent = optionValue;
      select.append(option);
    }
    if (value && !options.includes(value)) {
      const legacyOption = document.createElement("option");
      legacyOption.value = value;
      legacyOption.textContent = value;
      select.append(legacyOption);
    }
    select.value = value || "";
    return select;
  }

  function getSegmentByName(name) {
    return app.projectSegments.find(segment => segment.name === name);
  }

  function refreshSubsegmentSelect(row, value = "") {
    const select = row.querySelector('[data-field="subsegment"]');
    if (!select) return;
    const segment = getSegmentByName(row.querySelector('[data-field="segment"]')?.value);
    const options = segment ? segment.subsegments.map(subsegment => subsegment.name) : [];
    select.replaceWith(createSegmentSelect("subsegment", value, options));
  }

  function refreshSegmentSelects() {
    const rowsElement = document.getElementById("takeoff-rows");
    if (!rowsElement) return;
    for (const row of rowsElement.querySelectorAll("tr")) {
      const segmentSelect = row.querySelector('[data-field="segment"]');
      const subsegmentSelect = row.querySelector('[data-field="subsegment"]');
      if (!segmentSelect || !subsegmentSelect) continue;
      const segmentValue = segmentSelect.value;
      const subsegmentValue = subsegmentSelect.value;
      segmentSelect.replaceWith(createSegmentSelect(
        "segment",
        segmentValue,
        app.projectSegments.map(segment => segment.name)
      ));
      refreshSubsegmentSelect(row, subsegmentValue);
    }
  }

  function renderSegmentManager() {
    const list = document.getElementById("segment-list");
    const preview = document.getElementById("segment-preview-list");
    const subsegmentForm = document.getElementById("create-subsegment-form");
    if (!list || !preview || !subsegmentForm) return;

    list.replaceChildren();
    preview.replaceChildren();
    if (!app.projectSegments.length) {
      const emptyMessage = document.createElement("p");
      emptyMessage.className = "segment-manager-empty";
      emptyMessage.textContent = "No segments created yet.";
      list.append(emptyMessage);
      const previewMessage = emptyMessage.cloneNode(true);
      previewMessage.classList.add("segment-preview-name");
      previewMessage.textContent = "Create a segment to see the preview.";
      preview.append(previewMessage);
    }
    for (const segment of app.projectSegments) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "segment-item";
      button.setAttribute("aria-pressed", String(segment.id === app.selectedSegmentId));
      const name = document.createElement("span");
      name.textContent = segment.name;
      const count = document.createElement("small");
      count.textContent = `${segment.subsegments.length} subsegments`;
      button.append(name, count);
      button.addEventListener("click", () => {
        app.selectedSegmentId = segment.id;
        renderSegmentManager();
        document.getElementById("new-subsegment-name")?.focus();
      });
      list.append(button);

      const segmentHeading = document.createElement("p");
      segmentHeading.className = "segment-preview-name segment";
      segmentHeading.textContent = segment.name;
      preview.append(segmentHeading);
      for (const subsegment of segment.subsegments) {
        const subsegmentName = document.createElement("p");
        subsegmentName.className = "segment-preview-name subsegment";
        subsegmentName.textContent = subsegment.name;
        preview.append(subsegmentName);
      }
    }
    const selectedSegment = app.projectSegments.find(segment => segment.id === app.selectedSegmentId);
    subsegmentForm.hidden = !selectedSegment;
    const subsegmentList = document.getElementById("subsegment-list");
    if (subsegmentList) {
      subsegmentList.replaceChildren();
      if (selectedSegment) {
        const heading = document.getElementById("selected-segment-heading");
        if (heading) heading.textContent = selectedSegment.name;
        for (const subsegment of selectedSegment.subsegments) {
          const item = document.createElement("p");
          item.className = "segment-manager-empty";
          item.textContent = subsegment.name;
          subsegmentList.append(item);
        }
        if (!selectedSegment.subsegments.length) {
          const emptyMessage = document.createElement("p");
          emptyMessage.className = "segment-manager-empty";
          emptyMessage.textContent = "No subsegments created for this segment yet.";
          subsegmentList.append(emptyMessage);
        }
      }
    }
  }

  function openSegmentManager() {
    renderSegmentManager();
    const dialog = document.getElementById("segment-dialog");
    dialog.showModal();
    document.getElementById("new-segment-name")?.focus();
  }

  // Bind Segment Forms
  document.getElementById("create-segment-form")?.addEventListener("submit", event => {
    event.preventDefault();
    const input = document.getElementById("new-segment-name");
    const name = input.value.trim();
    if (!name) return;
    if (app.projectSegments.some(segment => segment.name.toLowerCase() === name.toLowerCase())) {
      input.setCustomValidity("A segment with this name already exists.");
      input.reportValidity();
      input.setCustomValidity("");
      return;
    }
    const segment = {
      id: `segment-${Date.now()}-${app.projectSegments.length + 1}`,
      name,
      subsegments: []
    };
    app.projectSegments.push(segment);
    app.selectedSegmentId = segment.id;
    input.value = "";
    refreshSegmentSelects();
    renderSegmentManager();
    if (app.updateSaveStatus) app.updateSaveStatus();
    document.getElementById("new-subsegment-name")?.focus();
  });

  document.getElementById("create-subsegment-form")?.addEventListener("submit", event => {
    event.preventDefault();
    const input = document.getElementById("new-subsegment-name");
    const name = input.value.trim();
    const segment = app.projectSegments.find(item => item.id === app.selectedSegmentId);
    if (!segment || !name) return;
    if (segment.subsegments.some(subsegment => subsegment.name.toLowerCase() === name.toLowerCase())) {
      input.setCustomValidity("A subsegment with this name already exists in this segment.");
      input.reportValidity();
      input.setCustomValidity("");
      return;
    }
    segment.subsegments.push({ id: `${segment.id}-subsegment-${segment.subsegments.length + 1}`, name });
    input.value = "";
    refreshSegmentSelects();
    renderSegmentManager();
    if (app.updateSaveStatus) app.updateSaveStatus();
    document.getElementById("new-subsegment-name")?.focus();
  });

  // Bind Segment Dialog controls
  const segmentDialog = document.getElementById("segment-dialog");
  const segmentPreviewDialog = document.getElementById("segment-preview-dialog");

  document.getElementById("close-segments")?.addEventListener("click", () => segmentDialog?.close());
  document.getElementById("dismiss-segments")?.addEventListener("click", () => segmentDialog?.close());
  document.getElementById("open-segment-preview")?.addEventListener("click", () => {
    renderSegmentManager();
    segmentPreviewDialog?.showModal();
    document.getElementById("close-segment-preview")?.focus();
  });
  document.getElementById("close-segment-preview")?.addEventListener("click", () => segmentPreviewDialog?.close());
  document.getElementById("dismiss-segment-preview")?.addEventListener("click", () => segmentPreviewDialog?.close());
  document.getElementById("print-segment-preview")?.addEventListener("click", () => {
    const clearPrintMode = () => document.body.classList.remove("segment-preview-print");
    document.body.classList.add("segment-preview-print");
    window.addEventListener("afterprint", clearPrintMode, { once: true });
    window.print();
  });

  segmentDialog?.addEventListener("cancel", event => {
    event.preventDefault();
    segmentDialog.close();
  });
  segmentPreviewDialog?.addEventListener("cancel", event => {
    event.preventDefault();
    segmentPreviewDialog.close();
  });
  segmentDialog?.addEventListener("click", event => {
    if (event.target === segmentDialog) segmentDialog.close();
  });
  segmentPreviewDialog?.addEventListener("click", event => {
    if (event.target === segmentPreviewDialog) segmentPreviewDialog.close();
  });

  app.normalizeProjectSegments = normalizeProjectSegments;
  app.createSegmentSelect = createSegmentSelect;
  app.getSegmentByName = getSegmentByName;
  app.refreshSubsegmentSelect = refreshSubsegmentSelect;
  app.refreshSegmentSelects = refreshSegmentSelects;
  app.renderSegmentManager = renderSegmentManager;
  app.openSegmentManager = openSegmentManager;
})();
