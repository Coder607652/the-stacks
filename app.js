const $ = id => document.getElementById(id);
const WORKER_URL = "PASTE_YOUR_CLOUDFLARE_WORKER_URL_HERE";
const CACHE_KEY = "theStacksBooks_cache_v2";
let authPassword = "";
let saveQueue = Promise.resolve();
let books = [];
let currentView = "overview";
let currentMethod = "details";
let scannerStream = null;
let scanLoop = null;
let coverData = "";

const categories = ["Islamic","History","Science","Fiction","Biography","Business & Finance","Personal Development","Education","General","Other"];
const escapeHTML = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const readBooks = () => {
  try {
    const current = localStorage.getItem(CACHE_KEY);
    if (current !== null) books = JSON.parse(current);
    else {
      // Migrate the original single-device version's local collection.
      books = JSON.parse(localStorage.getItem("theStacksBooks_v1") || "[]");
      if (books.length) localStorage.setItem(CACHE_KEY, JSON.stringify(books));
    }
  } catch { books = []; }
};
function setStorageStatus(title, description){ if($("storageTitle")) $("storageTitle").textContent=title; if($("storageDescription")) $("storageDescription").textContent=description; }
async function apiRequest(path, options={}){
  if(!WORKER_URL || WORKER_URL.includes("PASTE_YOUR_")) throw new Error("Add your Cloudflare Worker URL in app.js first.");
  const headers={"Content-Type":"application/json",...(options.headers||{})};
  if(authPassword) headers["X-Library-Password"]=authPassword;
  const response=await fetch(WORKER_URL.replace(/\/+$/,'')+path,{...options,headers});
  const data=await response.json().catch(()=>({error:"Unreadable server response."}));
  if(!response.ok) throw new Error(data.error||`Request failed (${response.status}).`);
  return data;
}
async function saveBooks(){
  render(); localStorage.setItem(CACHE_KEY,JSON.stringify(books));
  const payload=JSON.stringify({books});
  saveQueue=saveQueue.then(async()=>{
    setStorageStatus("Syncing…","Saving changes to GitHub");
    try{await apiRequest("/api/library",{method:"PUT",body:payload});setStorageStatus("GitHub synced","Your collection is in your private repository");}
    catch(err){setStorageStatus("Sync issue","Changes are cached on this device");toast("Could not sync: "+err.message);}
  });
  return saveQueue;
}
const hash = async (password, salt) => {
  const data = new TextEncoder().encode(salt + password);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
};
const randomSalt = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,"0")).join("");
function showLock(){
  $("lockScreen").classList.remove("hidden"); $("app").classList.add("hidden");
  $("lockTitle").textContent="Welcome to The Stacks";
  $("lockDescription").textContent="Enter your library password to connect to your collection.";
  $("passwordLabel").textContent="Library password";
  $("passwordInput").autocomplete="current-password";
  $("passwordInput").placeholder="Enter your library password";
  $("passwordButton").textContent="Unlock my library";
  setStorageStatus("Cloud library","Synced with your private GitHub repository");
}
$("passwordForm").addEventListener("submit",async e=>{
  e.preventDefault(); const password=$("passwordInput").value;
  $("passwordButton").disabled=true; $("passwordButton").textContent="Connecting…"; $("passwordError").textContent="";
  try{
    authPassword=password;
    await apiRequest("/api/auth",{method:"POST",body:JSON.stringify({})});
    const remote=await apiRequest("/api/library");
    const remoteBooks=Array.isArray(remote.books)?remote.books:[];
    let cached=[]; try{cached=JSON.parse(localStorage.getItem(CACHE_KEY)||"[]");}catch{}
    if(remoteBooks.length===0 && cached.length>0 && confirm(`Found ${cached.length} books saved in this browser. Upload them to your GitHub library?`)){
      books=cached; await apiRequest("/api/library",{method:"PUT",body:JSON.stringify({books})});
    }else books=remoteBooks;
    localStorage.setItem(CACHE_KEY,JSON.stringify(books)); $("passwordInput").value="";
    $("lockScreen").classList.add("hidden"); $("app").classList.remove("hidden");
    setStorageStatus("GitHub synced","Your collection is in your private repository"); render();
  }catch(err){authPassword="";$("passwordError").textContent=err.message||"Could not connect. Check your password and connection.";}
  finally{$("passwordButton").disabled=false;$("passwordButton").textContent="Unlock my library";}
});
function toast(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2600)}
function coverMarkup(book){return book.cover?`<img src="${book.cover}" alt="${escapeHTML(book.title)} cover">`:`<div class="cover-placeholder">${escapeHTML(book.title||"Untitled")}</div>`}
function card(book){return `<article class="book-card" data-id="${escapeHTML(book.id)}"><div class="book-cover">${coverMarkup(book)}</div><div class="book-meta"><h3>${escapeHTML(book.title)}</h3><p>${escapeHTML(book.author||"Unknown author")}</p><span class="badge ${book.status==="Reading"?"reading":book.status==="Completed"?"completed":""}">${escapeHTML(book.status||"Not started")}</span>${book.shelf?`<p class="shelf-label">Shelf: ${escapeHTML(book.shelf)}</p>`:""}</div></article>`}
function bindCards(container){container.querySelectorAll(".book-card").forEach(el=>el.addEventListener("click",()=>openDetails(el.dataset.id)))}
function render(){
  const total=books.length, reading=books.filter(b=>b.status==="Reading").length, done=books.filter(b=>b.status==="Completed").length, borrowed=books.filter(b=>b.borrowedTo).length, unread=total-reading-done;
  $("totalBooks").textContent=total; $("readingCount").textContent=reading; $("completedCount").textContent=done; $("borrowedCount").textContent=borrowed; $("navBookCount").textContent=total;
  $("legendDone").textContent=done; $("legendReading").textContent=reading; $("legendUnread").textContent=unread;
  const percent=total?Math.round(done/total*100):0; $("progressPercent").textContent=percent+"%"; $("progressRing").style.background=`conic-gradient(var(--accent) ${percent*3.6}deg,#34392f 0deg)`;
  $("todayDate").textContent=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric"}).format(new Date()).toUpperCase();
  const sorted=[...books].sort((a,b)=>b.created-a.created);
  $("recentBooks").innerHTML=sorted.slice(0,3).map(card).join("")||`<div class="empty-state"><span>▤</span><h3>Your shelves are waiting</h3><p>Add a book to start your collection.</p></div>`;
  bindCards($("recentBooks"));
  const allCategories=[...new Set([...categories,...books.map(b=>b.category).filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
  $("categorySuggestions").innerHTML=allCategories.map(c=>`<option value="${escapeHTML(c)}"></option>`).join("");
  $("categoryNav").innerHTML=allCategories.slice(0,12).map(c=>`<button class="nav-item" data-category="${escapeHTML(c)}"><span>·</span>${escapeHTML(c)}</button>`).join("");
  $("categoryNav").querySelectorAll("button").forEach(b=>b.onclick=()=>{showView("books");$("categoryFilter").value=b.dataset.category;renderBookLists()});
  $("categoryFilter").innerHTML='<option value="">All categories</option>'+allCategories.map(c=>`<option>${escapeHTML(c)}</option>`).join("");
  renderBookLists();
}
function renderBookLists(){
 const q=($("bookSearch").value||"").toLowerCase(),cat=$("categoryFilter").value,status=$("statusFilter").value,sort=$("sortBooks").value;
 let list=books.filter(b=>(!cat||b.category===cat)&&(!status||b.status===status)&&[b.title,b.author,b.isbn,b.publisher,b.shelf,b.category].join(" ").toLowerCase().includes(q));
 list.sort((a,b)=>sort==="title"?a.title.localeCompare(b.title):sort==="author"?(a.author||"").localeCompare(b.author||""):b.created-a.created);
 $("allBooksGrid").innerHTML=list.map(card).join(""); $("emptyBooks").classList.toggle("hidden",list.length>0);bindCards($("allBooksGrid"));
 const r=books.filter(b=>b.status==="Reading"); $("readingGrid").innerHTML=r.map(card).join("");$("emptyReading").classList.toggle("hidden",r.length>0);bindCards($("readingGrid"));
 const l=books.filter(b=>b.borrowedTo); $("borrowedGrid").innerHTML=l.map(card).join("");$("emptyBorrowed").classList.toggle("hidden",l.length>0);bindCards($("borrowedGrid"));
}
function showView(view){
 currentView=view;document.querySelectorAll(".view").forEach(v=>v.classList.add("hidden"));$(view+"View").classList.remove("hidden");
 document.querySelectorAll(".nav-item[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
 $("crumb").textContent=view.toUpperCase();renderBookLists();
}
document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>showView(b.dataset.view));
document.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>showView(b.dataset.go));
["bookSearch","categoryFilter","statusFilter","sortBooks"].forEach(id=>$(id).addEventListener("input",renderBookLists));
$("quickSearch").onclick=()=>{showView("books");$("bookSearch").focus()};
function openAdd(book=null){
 $("bookForm").reset();$("bookId").value=book?.id||"";coverData=book?.cover||"";$("modalTitle").textContent=book?"Edit book":"Add a book";
 $("titleInput").value=book?.title||"";$("authorInput").value=book?.author||"";$("isbnInput").value=book?.isbn||"";$("publisherInput").value=book?.publisher||"";
 $("bookCategory").value=book?.category||"General";$("bookStatus").value=book?.status||"Not started";$("shelfInput").value=book?.shelf||"";$("notesInput").value=book?.notes||"";
 updateCoverPreview();setMethod("details");$("bookDialog").showModal();
}
$("addBookTop").onclick=()=>openAdd();$("addBookList").onclick=()=>openAdd();document.querySelectorAll("[data-add]").forEach(b=>b.onclick=()=>openAdd());
$("closeModal").onclick=$("cancelModal").onclick=()=>{$("bookDialog").close();stopScanner()};
function setMethod(method){currentMethod=method;document.querySelectorAll(".method").forEach(b=>b.classList.toggle("active",b.dataset.method===method));$("scanPanel").classList.toggle("hidden",method!=="scan");$("coverPanel").classList.toggle("hidden",method!=="cover");if(method!=="scan")stopScanner()}
document.querySelectorAll(".method").forEach(b=>b.onclick=()=>setMethod(b.dataset.method));
function updateCoverPreview(){if(coverData){$("formCoverPreview").src=coverData;$("formCoverPreview").classList.remove("hidden");$("coverPlaceholder").classList.add("hidden")}else{$("formCoverPreview").classList.add("hidden");$("coverPlaceholder").classList.remove("hidden")}}
function fileToData(file,cb){const reader=new FileReader();reader.onload=()=>cb(reader.result);reader.readAsDataURL(file)}
$("formCover").onchange=e=>{const f=e.target.files[0];if(f)fileToData(f,d=>{coverData=d;updateCoverPreview()})};
$("coverFile").onchange=e=>{const f=e.target.files[0];if(!f)return;fileToData(f,d=>{$("coverPreview").src=d;$("coverPreview").classList.remove("hidden");$("ocrMessage").textContent="Photo selected. Enter the title and author in the form; automatic on-device OCR is not bundled in this no-API version.";coverData=d;updateCoverPreview()})};

async function lookupISBN(){
  const isbn=$("isbnInput").value.replace(/[\s-]/g,"").trim();
  if(!isbn){$("isbnMessage").textContent="Enter or scan an ISBN first.";return;}
  $("isbnMessage").textContent="Searching Open Library…"; $("lookupIsbn").disabled=true;
  try{
    const url=`https://openlibrary.org/api/books?bibkeys=${encodeURIComponent("ISBN:"+isbn)}&format=json&jscmd=data`;
    const response=await fetch(url); if(!response.ok) throw new Error("Book catalogue unavailable.");
    const data=await response.json(), book=data["ISBN:"+isbn];
    if(!book){$("isbnMessage").textContent="No match found. Check the ISBN or enter details manually.";return;}
    $("isbnInput").value=isbn; if(book.title) $("titleInput").value=book.title;
    if(Array.isArray(book.authors)) $("authorInput").value=book.authors.map(a=>a.name).join(", ");
    if(Array.isArray(book.publishers)) $("publisherInput").value=book.publishers.map(p=>p.name).join(", ");
    const cover=book.cover?.large||book.cover?.medium||book.cover?.small;
    if(cover){coverData=cover;updateCoverPreview();}
    $("isbnMessage").textContent="Book found. Check the details and save.";
  }catch(err){$("isbnMessage").textContent=err.message||"Lookup failed. Enter details manually.";}
  finally{$("lookupIsbn").disabled=false;}
}
$("lookupIsbn").onclick=lookupISBN;
$("isbnInput").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();lookupISBN();}});

$("bookForm").addEventListener("submit",e=>{
 e.preventDefault();const id=$("bookId").value||crypto.randomUUID();const old=books.find(b=>b.id===id);
 const book={id,title:$("titleInput").value.trim(),author:$("authorInput").value.trim(),isbn:$("isbnInput").value.trim(),publisher:$("publisherInput").value.trim(),category:$("bookCategory").value.trim()||"General",shelf:$("shelfInput").value.trim(),status:$("bookStatus").value,notes:$("notesInput").value.trim(),cover:coverData,created:old?.created||Date.now(),borrowedTo:old?.borrowedTo||"",dueDate:old?.dueDate||""};
 if(old)books=books.map(b=>b.id===id?book:b);else books.unshift(book);saveBooks();$("bookDialog").close();stopScanner();toast(old?"Book updated":"Book added to your library");
});
function stopScanner(){if(scanLoop)cancelAnimationFrame(scanLoop);scanLoop=null;if(scannerStream){scannerStream.getTracks().forEach(t=>t.stop());scannerStream=null}$("cameraVideo").srcObject=null}
$("startScanner").onclick=async()=>{
 if(!("BarcodeDetector" in window)){ $("scanMessage").textContent="Barcode scanning is not supported by this browser. You can type the ISBN manually.";return}
 try{scannerStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});$("cameraVideo").srcObject=scannerStream;await $("cameraVideo").play();const detector=new BarcodeDetector({formats:["ean_13","ean_8","upc_a","upc_e"]});$("scanMessage").textContent="Scanning… hold the barcode steady.";
 const tick=async()=>{if(!scannerStream)return;try{const codes=await detector.detect($("cameraVideo"));if(codes.length){$("isbnInput").value=codes[0].rawValue;$("scanMessage").textContent="Barcode detected. Looking up the book…";stopScanner();lookupISBN();return}}catch{}scanLoop=requestAnimationFrame(tick)};tick();
 }catch{$("scanMessage").textContent="Camera permission was not granted. You can enter the ISBN manually."}
};
function openDetails(id){
 const b=books.find(x=>x.id===id);if(!b)return;
 $("detailDialog").innerHTML=`<div class="modal-heading"><div><p class="eyebrow">${escapeHTML(b.category)}</p><h2>Book details</h2></div><button class="close-button" id="detailClose">×</button></div><div class="detail-content"><div class="book-cover">${coverMarkup(b)}</div><div><h2>${escapeHTML(b.title)}</h2><p>${escapeHTML(b.author||"Unknown author")}</p><span class="badge ${b.status==="Reading"?"reading":b.status==="Completed"?"completed":""}">${escapeHTML(b.status)}</span><p><b>ISBN:</b> ${escapeHTML(b.isbn||"Not recorded")}<br><b>Publisher:</b> ${escapeHTML(b.publisher||"Not recorded")}<br><b>Shelf:</b> ${escapeHTML(b.shelf||"Not recorded")}<br><b>Notes:</b> ${escapeHTML(b.notes||"None")}</p>${b.borrowedTo?`<p><b>Lent to:</b> ${escapeHTML(b.borrowedTo)} ${b.dueDate?"· Due "+escapeHTML(b.dueDate):""}</p>`:""}</div></div><div class="detail-actions"><button class="button secondary" id="editBook">Edit details</button><button class="button secondary" id="lendBook">${b.borrowedTo?"Mark returned":"Lend this book"}</button><button class="button secondary" id="deleteBook">Delete</button></div>`;
 $("detailDialog").showModal();$("detailClose").onclick=()=>$("detailDialog").close();
 $("editBook").onclick=()=>{$("detailDialog").close();openAdd(b)};
 $("lendBook").onclick=()=>{if(b.borrowedTo){b.borrowedTo="";b.dueDate=""}else{const who=prompt("Who are you lending this book to?");if(!who)return;b.borrowedTo=who.trim();b.dueDate=prompt("Optional return date (e.g. 15 Jan 2027):")||""}saveBooks();$("detailDialog").close();toast("Borrowing record updated")};
 $("deleteBook").onclick=()=>{if(confirm(`Delete "${b.title}" from your library?`)){books=books.filter(x=>x.id!==id);saveBooks();$("detailDialog").close();toast("Book deleted")}};
}
$("exportButton").onclick=()=>{const blob=new Blob([JSON.stringify({app:"The Stacks",version:1,exported:new Date().toISOString(),books},null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="the-stacks-backup.json";a.click();URL.revokeObjectURL(a.href);toast("Backup exported")};
$("importButton").onclick=()=>$("importFile").click();
$("importFile").onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const data=JSON.parse(r.result);if(!Array.isArray(data.books))throw Error();if(confirm(`Import ${data.books.length} books? This replaces the current collection.`)){books=data.books;saveBooks();toast("Backup imported")}}catch{toast("That backup file could not be read")}};r.readAsText(f);e.target.value=""};
$("lockButton").onclick=()=>{stopScanner();authPassword="";showLock()};
readBooks();showLock();
