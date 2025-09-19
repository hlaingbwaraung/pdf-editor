pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// DOM Elements
const pdfContainer = document.querySelector('.pdf-container');
const uploadContainer = document.querySelector('.upload-container');
const pdfViewer = document.querySelector('.pdf-viewer');
const canvas = document.getElementById('pdf-render-canvas');
const ctx = canvas.getContext('2d');
const pageNum = document.getElementById('page-num');
const pageCount = document.getElementById('page-count');
const prevButton = document.getElementById('prev-page');
const nextButton = document.getElementById('next-page');
const eraseButton = document.getElementById('erase-mode');
const saveButton = document.getElementById('save-pdf');
const textButton = document.getElementById('text-mode');
const textInput = document.getElementById('text-input');
const textColor = document.getElementById('text-color');
const fontSize = document.getElementById('font-size');
const undoButton = document.getElementById('undo-btn');

// PDF variables
let pdfDoc = null;
let pageNumber = 1;
let pdfScale = 1.5;
let isEraseMode = false;
let isTextMode = false;
let modifications = [];
let isDrawing = false;
let lastX = 0;
let lastY = 0;
let textElements = [];
let undoStack = [];

// --- Drag & Drop PDF ---
pdfContainer.addEventListener('dragover', (e) => {
    e.preventDefault();
    pdfContainer.style.borderColor = '#0d6efd';
});
pdfContainer.addEventListener('dragleave', (e) => {
    e.preventDefault();
    pdfContainer.style.borderColor = '#ccc';
});
pdfContainer.addEventListener('drop', (e) => {
    e.preventDefault();
    pdfContainer.style.borderColor = '#ccc';
    const file = e.dataTransfer.files[0];
    if (file && file.type === 'application/pdf') {
        handlePDFUpload(file);
    } else {
        alert('Please upload a PDF file');
    }
});
pdfContainer.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf';
    input.onchange = (e) => {
        const file = e.target.files[0];
        if (file) handlePDFUpload(file);
    };
    input.click();
});

// --- PDF Load ---
function handlePDFUpload(file) {
    const reader = new FileReader();
    reader.onload = async function(e) {
        try {
            const typedArray = new Uint8Array(e.target.result);
            loadPdfDocument(typedArray);
        } catch (error) {
            console.error('Error loading PDF:', error);
            alert('Error loading PDF file');
        }
    };
    reader.readAsArrayBuffer(file);
}
async function loadPdfDocument(pdfData) {
    try {
        pdfDoc = await pdfjsLib.getDocument({ data: pdfData }).promise;
        pageCount.textContent = pdfDoc.numPages;
        pageNumber = 1;
        renderPage(pageNumber);
        uploadContainer.classList.add('hidden');
        pdfViewer.classList.add('active');
        initializeTools();
        undoStack = []; // Clear undo stack for new PDF
    } catch (error) {
        console.error('Error:', error);
        alert('Error loading PDF document');
    }
}

// --- Tools Initialization ---
function initializeTools() {
    // Remove previous listeners to avoid duplicates
    canvas.onmousedown = null;
    canvas.onmousemove = null;
    canvas.onmouseup = null;
    canvas.onmouseout = null;
    canvas.onclick = null;

    initializeEraser();
    initializeTextTool();
}

// --- Eraser Tool ---
function initializeEraser() {
    canvas.addEventListener('mousedown', startErasing);
    canvas.addEventListener('mousemove', erase);
    canvas.addEventListener('mouseup', stopErasing);
    canvas.addEventListener('mouseout', stopErasing);
}
function startErasing(e) {
    if (!isEraseMode) return;
    isDrawing = true;
}
function erase(e) {
    if (!isDrawing || !isEraseMode) return;
    const [x, y] = getMousePos(canvas, e);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2, false);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    // Add erase modification for undo functionality
    modifications.push({
        type: 'erase',
        x: x / canvas.width,
        y: y / canvas.height,
        radius: 10 / canvas.width,
        page: pageNumber
    });

    // Re-render modifications after each erase
    renderModifications();
}
function stopErasing() {
    isDrawing = false;
}
function getMousePos(canvas, e) {
    const rect = canvas.getBoundingClientRect();
    return [
        (e.clientX - rect.left) * (canvas.width / rect.width),
        (e.clientY - rect.top) * (canvas.height / rect.height)
    ];
}

// --- Text Tool ---
function initializeTextTool() {
    canvas.addEventListener('click', handleTextClick);
}
function handleTextClick(e) {
    if (!isTextMode || !textInput.value) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);

    // Create draggable text element
    const textDiv = document.createElement('div');
    textDiv.innerHTML = textInput.value;
    textDiv.className = 'draggable-text';
    textDiv.style.cssText = `
        position: absolute;
        left: ${e.clientX - rect.left + pdfViewer.scrollLeft}px;
        top: ${e.clientY - rect.top + pdfViewer.scrollTop - parseInt(fontSize.value)}px;
        color: ${textColor.value};
        font-size: ${fontSize.value}px;
        font-family: Arial;
        cursor: move;
        user-select: none;
        z-index: 1000;
        padding: 2px 5px;
        background: rgba(255,255,255,0.01);
    `;

    // --- Add resize handle ---
    const resizeHandle = document.createElement('span');
    resizeHandle.style.cssText = `
        display: inline-block;
        width: 14px;
        height: 14px;
        background: #0d6efd;
        border-radius: 50%;
        position: absolute;
        right: -10px;
        bottom: -10px;
        cursor: nwse-resize;
        z-index: 1001;
    `;
    textDiv.appendChild(resizeHandle);

    pdfViewer.appendChild(textDiv);
    textElements.push({ element: textDiv, page: pageNumber });

    // --- Drag functionality ---
    let isDragging = false, offsetX, offsetY;
    textDiv.addEventListener('mousedown', function(ev) {
        if (!isTextMode || ev.target === resizeHandle) return;
        isDragging = true;
        offsetX = ev.clientX - textDiv.offsetLeft;
        offsetY = ev.clientY - textDiv.offsetTop;
        document.onmousemove = function(ev) {
            if (!isDragging) return;
            textDiv.style.left = `${ev.clientX - offsetX}px`;
            textDiv.style.top = `${ev.clientY - offsetY}px`;
        };
        document.onmouseup = function() {
            isDragging = false;
            document.onmousemove = null;
            document.onmouseup = null;
        };
    });

    // --- Resize functionality ---
    let isResizing = false, startY, startFontSize;
    resizeHandle.addEventListener('mousedown', function(ev) {
        ev.stopPropagation();
        isResizing = true;
        startY = ev.clientY;
        startFontSize = parseInt(window.getComputedStyle(textDiv).fontSize);
        document.onmousemove = function(ev) {
            if (!isResizing) return;
            let newFontSize = Math.max(8, startFontSize + (ev.clientY - startY));
            textDiv.style.fontSize = `${newFontSize}px`;
        };
        document.onmouseup = function() {
            isResizing = false;
            document.onmousemove = null;
            document.onmouseup = null;
        };
    });

    // --- Double click to finalize ---
    textDiv.addEventListener('dblclick', function() {
        const rect = canvas.getBoundingClientRect();
        const x = (textDiv.offsetLeft - rect.left) * (canvas.width / rect.width);
        const y = (textDiv.offsetTop - rect.top + parseInt(textDiv.style.fontSize)) * (canvas.height / rect.height);
        const finalFontSize = parseInt(textDiv.style.fontSize);

        modifications.push({
            type: 'text',
            x: x / canvas.width,
            y: y / canvas.height,
            text: textDiv.childNodes[0].nodeValue,
            color: textDiv.style.color,
            fontSize: finalFontSize / canvas.height,
            page: pageNumber
        });

        ctx.fillStyle = textDiv.style.color;
        ctx.font = `${finalFontSize}px Arial`;
        ctx.fillText(textDiv.childNodes[0].nodeValue, x, y);

        textDiv.remove();
        textElements = textElements.filter(item => item.element !== textDiv);
    });
}

// --- Render Modifications ---
function renderModifications() {
    modifications.forEach(mod => {
        if (mod.page === pageNumber) {
            if (mod.type === 'text') {
                ctx.fillStyle = mod.color;
                ctx.font = `${mod.fontSize * canvas.height}px Arial`;
                ctx.fillText(
                    mod.text,
                    mod.x * canvas.width,
                    mod.y * canvas.height
                );
            } else if (mod.type === 'erase') {
                ctx.globalCompositeOperation = 'destination-out';
                ctx.beginPath();
                ctx.arc(
                    mod.x * canvas.width,
                    mod.y * canvas.height,
                    mod.radius * canvas.width,
                    0, Math.PI * 2
                );
                ctx.fill();
                ctx.globalCompositeOperation = 'source-over';
            }
        }
    });
}

// --- Render PDF Page ---
async function renderPage(num) {
    try {
        const page = await pdfDoc.getPage(num);
        const viewport = page.getViewport({ scale: pdfScale });
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        const renderContext = { canvasContext: ctx, viewport: viewport };
        await page.render(renderContext).promise;
        pageNum.textContent = num;
        renderModifications();
        updateTextElements(num);
    } catch (error) {
        console.error('Error rendering page:', error);
        alert('Error rendering page');
    }
}

// --- Show/Hide Draggable Texts ---
function updateTextElements(newPageNumber) {
    textElements.forEach(item => {
        item.element.style.display = (item.page === newPageNumber) ? 'block' : 'none';
    });
}

// --- Navigation ---
prevButton.addEventListener('click', () => {
    if (pageNumber > 1) {
        pageNumber--;
        renderPage(pageNumber);
        updateTextElements(pageNumber);
    }
});
nextButton.addEventListener('click', () => {
    if (pageNumber < pdfDoc.numPages) {
        pageNumber++;
        renderPage(pageNumber);
        updateTextElements(pageNumber);
    }
});

// --- Tool Buttons ---
eraseButton.addEventListener('click', () => {
    isEraseMode = !isEraseMode;
    isTextMode = false;
    eraseButton.classList.toggle('active');
    textButton.classList.remove('active');
    textInput.classList.add('d-none');
    textColor.classList.add('d-none');
    fontSize.classList.add('d-none');
    canvas.style.cursor = isEraseMode ? 'crosshair' : 'default';
});
textButton.addEventListener('click', () => {
    isTextMode = !isTextMode;
    isEraseMode = false;
    textButton.classList.toggle('active');
    eraseButton.classList.remove('active');
    textInput.classList.toggle('d-none');
    textColor.classList.toggle('d-none');
    fontSize.classList.toggle('d-none');
    canvas.style.cursor = isTextMode ? 'text' : 'default';
});

// --- Undo Button ---
function undoLastAction() {
    if (modifications.length === 0) return;

    // Find last modification for current page
    for (let i = modifications.length - 1; i >= 0; i--) {
        if (modifications[i].page === pageNumber) {
            // Store in undo stack and remove from modifications
            undoStack.push(modifications.splice(i, 1)[0]);
            // Re-render the page
            renderPage(pageNumber);
            renderModifications(); // Ensure modifications are rendered after undo
            break;
        }
    }
}
document.addEventListener('keydown', function(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        undoLastAction();
    }
});
undoButton.addEventListener('click', undoLastAction);

// --- Redo functionality (Optional) ---
document.addEventListener('keydown', function(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        if (undoStack.length > 0) {
            const redoAction = undoStack.pop();
            modifications.push(redoAction);
            renderPage(pageNumber);
        }
    }
});

// --- Save PDF ---
saveButton.addEventListener('click', async () => {
    if (!pdfDoc) {
        alert('No PDF loaded to save');
        return;
    }
    try {
        // Finalize any active draggable text elements
        const canvasRect = canvas.getBoundingClientRect();
        document.querySelectorAll('.draggable-text').forEach(textDiv => {
            const x = (textDiv.offsetLeft - canvasRect.left) * (canvas.width / canvasRect.width);
            const y = (textDiv.offsetTop - canvasRect.top + parseInt(textDiv.style.fontSize)) * (canvas.height / canvasRect.height);
            modifications.push({
                type: 'text',
                x: x / canvas.width,
                y: y / canvas.height,
                text: textDiv.innerHTML,
                color: textDiv.style.color,
                fontSize: parseInt(textDiv.style.fontSize) / canvas.height,
                page: pageNumber
            });
            textDiv.remove();
        });

        // Create temp canvas with white background
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = canvas.width;
        tempCanvas.height = canvas.height;
        const tempCtx = tempCanvas.getContext('2d');
        tempCtx.fillStyle = '#fff';
        tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

        // Render PDF page
        const page = await pdfDoc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: pdfScale });
        await page.render({ canvasContext: tempCtx, viewport: viewport }).promise;

        // Render modifications
        modifications.forEach(mod => {
            if (mod.page === pageNumber) {
                if (mod.type === 'text') {
                    tempCtx.fillStyle = mod.color;
                    tempCtx.font = `${mod.fontSize * tempCanvas.height}px Arial`;
                    tempCtx.fillText(
                        mod.text,
                        mod.x * tempCanvas.width,
                        mod.y * tempCanvas.height
                    );
                } else if (mod.type === 'erase') {
                    tempCtx.fillStyle = '#fff';
                    tempCtx.beginPath();
                    tempCtx.arc(
                        mod.x * tempCanvas.width,
                        mod.y * tempCanvas.height,
                        mod.radius * tempCanvas.width,
                        0, Math.PI * 2
                    );
                    tempCtx.fill();
                }
            }
        });

        // Save as PDF
        const pdf = new jspdf.jsPDF({
            orientation: tempCanvas.width > tempCanvas.height ? 'l' : 'p',
            unit: 'px',
            format: [tempCanvas.width, tempCanvas.height]
        });
        const imgData = tempCanvas.toDataURL('image/jpeg', 1.0);
        pdf.addImage(imgData, 'JPEG', 0, 0, tempCanvas.width, tempCanvas.height);
        pdf.save('edited-document.pdf');
        tempCanvas.remove();
        renderPage(pageNumber);
    } catch (error) {
        console.error('Error saving PDF:', error);
        alert('Error saving the modified PDF');
    }
});

// --- Navbar Menu ---
document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', (e) => {
        e.preventDefault();
        const action = e.target.textContent;
        switch(action) {
            case 'Home':
                uploadContainer.classList.remove('hidden');
                pdfViewer.classList.remove('active');
                pdfDoc = null;
                break;
            case 'Open PDF':
                pdfContainer.click();
                break;
            case 'Save':
                if (pdfDoc) saveButton.click();
                else alert('No PDF loaded to save');
                break;
        }
    });
});

// CSS for draggable text
const style = document.createElement('style');
style.textContent = `
    .draggable-text {
        position: absolute;
        cursor: move;
        user-select: none;
        background: rgba(255,255,255,0.01);
        transition: outline 0.2s;
    }
    .draggable-text:hover {
        outline: 1px dashed #0d6efd;
    }
    .draggable-text span {
        pointer-events: auto;
    }
`;
document.head.appendChild(style);