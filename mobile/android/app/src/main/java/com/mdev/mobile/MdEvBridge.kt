package com.mdev.mobile

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.annotation.RequiresApi
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.ArrayDeque
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * Implementation of docs/JSBRIDGE.md v1.0 (13 methods).
 *
 * Contract recap:
 *   JS -> native : window.MdEvBridgeNative.invoke(method, argsJson, callbackId)
 *   native -> JS : window.__MdEvBridgeCallback(callbackId, resultJson)
 *   resultJson   : { success: boolean, data?: any, error?: string }
 *
 * All work runs on a background executor. The JS callback is always posted to
 * the main thread and is guarded so that it fires exactly once per callbackId.
 * SAF pickers and the legacy storage permission request are suspended requests
 * resumed from MainActivity.onActivityResult / onRequestPermissionsResult.
 */
class MdEvBridge(
    private val activity: Activity,
    private val webView: WebView,
) {
    private val context: Context = activity.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val executor = Executors.newFixedThreadPool(THREAD_COUNT)

    /** The whole app-private files tree; nothing may be resolved outside it. */
    private val sandboxRoot: File = try {
        context.filesDir.canonicalFile
    } catch (e: IOException) {
        context.filesDir
    }

    /** Default workspace returned by getDocumentsDir. */
    private val documentsRoot: File = File(sandboxRoot, "documents")

    private val prefs: SharedPreferences =
        context.getSharedPreferences("mdev_settings", Context.MODE_PRIVATE)

    private val requestSeq = AtomicInteger(1000)
    private val pending = ConcurrentHashMap<Int, Pending>()
    private val callbackGuard: MutableSet<String> = ConcurrentHashMap.newKeySet()

    private data class Pending(
        val callbackId: String,
        val kind: Kind,
        val args: JSONObject = JSONObject(),
        val extensions: List<String> = emptyList(),
    )

    private enum class Kind { PICK_FILE, PICK_DIRECTORY, EXPORT_PERMISSION }

    private class BridgeException(val code: String) : Exception(code)

    init {
        try {
            documentsRoot.mkdirs()
        } catch (e: Exception) {
            // Created lazily by getDocumentsDir / file operations as well.
        }
    }

    // ------------------------------------------------------------------
    // JS entry point
    // ------------------------------------------------------------------

    @JavascriptInterface
    fun invoke(method: String, argsJson: String, callbackId: String) {
        val args = try {
            if (argsJson.isBlank()) JSONObject() else JSONObject(argsJson)
        } catch (e: Exception) {
            // Contract 5.5: malformed JSON -> invalid_path
            callbackOnce(callbackId, failure("invalid_path"))
            return
        }

        when (method) {
            // SAF and permission requests must be started from the main thread.
            "pickFile" -> postMain { startPickFile(args, callbackId) }
            "pickDirectory" -> postMain { startPickDirectory(callbackId) }
            else -> executor.execute {
                try {
                    if (method == "exportFile" && needWritePermission()) {
                        postMain {
                            val code = requestSeq.incrementAndGet()
                            pending[code] = Pending(callbackId, Kind.EXPORT_PERMISSION, args)
                            ActivityCompat.requestPermissions(
                                activity,
                                arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE),
                                code,
                            )
                        }
                        return@execute
                    }
                    callbackOnce(callbackId, dispatch(method, args).toString())
                } catch (e: BridgeException) {
                    callbackOnce(callbackId, failure(e.code))
                } catch (e: Throwable) {
                    callbackOnce(callbackId, failure("io_error"))
                }
            }
        }
    }

    /** Called by MainActivity.onActivityResult. */
    fun handleActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        val req = pending.remove(requestCode) ?: return
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
            // Contract: cancellation is NOT an error -> success:true, data:null
            callbackOnce(req.callbackId, ok(JSONObject.NULL))
            return
        }
        executor.execute {
            try {
                grantPersistableUri(uri)
                val result = when (req.kind) {
                    Kind.PICK_FILE -> handlePickedFile(uri, req.extensions)
                    Kind.PICK_DIRECTORY -> handlePickedDirectory(uri)
                    else -> ok(JSONObject())
                }
                callbackOnce(req.callbackId, result.toString())
            } catch (e: BridgeException) {
                callbackOnce(req.callbackId, failure(e.code))
            } catch (e: Throwable) {
                callbackOnce(req.callbackId, failure("io_error"))
            }
        }
    }

    /** Called by MainActivity.onRequestPermissionsResult. */
    fun handleRequestPermissionsResult(requestCode: Int, grantResults: IntArray) {
        val req = pending.remove(requestCode) ?: return
        if (grantResults.isEmpty() ||
            grantResults[0] != PackageManager.PERMISSION_GRANTED
        ) {
            callbackOnce(req.callbackId, failure("permission_denied"))
            return
        }
        executor.execute {
            try {
                val rawName = req.args.optString("name")
                if (rawName.isBlank()) throw BridgeException("invalid_path")
                val bytes = req.args.optString("content").toByteArray(StandardCharsets.UTF_8)
                val path = exportLegacy(safeFileName(rawName), bytes)
                callbackOnce(req.callbackId, ok(JSONObject().put("path", path)).toString())
            } catch (e: BridgeException) {
                callbackOnce(req.callbackId, failure(e.code))
            } catch (e: Throwable) {
                callbackOnce(req.callbackId, failure("io_error"))
            }
        }
    }

    // ------------------------------------------------------------------
    // Method dispatch - returns the full BridgeResult JSON
    // ------------------------------------------------------------------

    private fun dispatch(method: String, args: JSONObject): JSONObject = when (method) {
        "getPlatform" -> ok("android")

        "getDocumentsDir" -> {
            if (!documentsRoot.exists() && !documentsRoot.mkdirs()) {
                throw BridgeException("permission_denied")
            }
            val root = canonicalOf(documentsRoot)
            ok(JSONObject()
                .put("path", root.absolutePath)
                .put("name", root.name))
        }

        "readFile" -> {
            val file = resolvePath(args.optString("path")) ?: throw BridgeException("invalid_path")
            if (!file.exists()) throw BridgeException("file_not_found")
            if (file.isDirectory) throw BridgeException("unsupported_type")
            val bytes = try {
                file.readBytes()
            } catch (e: IOException) {
                throw BridgeException("io_error")
            }
            ok(JSONObject()
                .put("content", decodeUtf8(bytes))
                .put("name", file.name)
                .put("size", bytes.size))
        }

        "writeFile" -> {
            val file = resolvePath(args.optString("path")) ?: throw BridgeException("invalid_path")
            val bytes = args.optString("content").toByteArray(StandardCharsets.UTF_8)
            atomicWrite(file, bytes)
            ok(JSONObject()
                .put("path", file.absolutePath)
                .put("size", bytes.size))
        }

        "createFile" -> {
            val parent = resolvePath(args.optString("parentPath"))
                ?: throw BridgeException("invalid_path")
            if (!parent.exists()) throw BridgeException("file_not_found")
            if (!parent.isDirectory) throw BridgeException("invalid_path")
            val name = args.optString("name")
            if (!isValidLeafName(name)) throw BridgeException("invalid_path")
            val target = File(parent, name)
            if (target.exists()) throw BridgeException("already_exists")
            val bytes = args.optString("content").toByteArray(StandardCharsets.UTF_8)
            atomicWrite(target, bytes)
            ok(JSONObject()
                .put("path", target.absolutePath)
                .put("name", target.name))
        }

        "listDirectory" -> {
            val dir = resolvePath(args.optString("path")) ?: throw BridgeException("invalid_path")
            if (!dir.exists()) throw BridgeException("file_not_found")
            if (!dir.isDirectory) throw BridgeException("invalid_path")
            val children = dir.listFiles() ?: throw BridgeException("io_error")
            val entries = children
                .filter { !it.name.startsWith(".") }
                .sortedWith(compareBy<File> { !it.isDirectory }.thenBy { it.name })
                .map { child ->
                    JSONObject()
                        .put("name", child.name)
                        .put("path", child.absolutePath)
                        .put("isDirectory", child.isDirectory)
                        .put("size", if (child.isDirectory) 0L else child.length())
                        .put("modified", child.lastModified())
                }
            ok(JSONObject().put("entries", JSONArray(entries)))
        }

        "getSettings" -> {
            val raw = prefs.getString(KEY_SETTINGS, null)
            val settings = if (raw.isNullOrBlank()) {
                JSONObject()
            } else {
                try {
                    JSONObject(raw)
                } catch (e: Exception) {
                    JSONObject()
                }
            }
            ok(settings)
        }

        "setSettings" -> {
            val settings = args.optJSONObject("settings") ?: throw BridgeException("invalid_path")
            if (!prefs.edit().putString(KEY_SETTINGS, settings.toString()).commit()) {
                throw BridgeException("io_error")
            }
            ok(JSONObject().put("success", true))
        }

        "exportFile" -> {
            val name = args.optString("name")
            if (name.isBlank()) throw BridgeException("invalid_path")
            val mime = args.optString("mime", "text/markdown")
            val bytes = args.optString("content").toByteArray(StandardCharsets.UTF_8)
            val safeName = safeFileName(name)
            val path = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                exportViaMediaStore(safeName, mime, bytes)
            } else {
                exportLegacy(safeName, bytes)
            }
            ok(JSONObject().put("path", path))
        }

        "showToast" -> {
            val message = args.optString("message")
            postMain { Toast.makeText(context, message, Toast.LENGTH_SHORT).show() }
            ok(JSONObject())
        }

        "openExternal" -> {
            val uri = try {
                Uri.parse(args.optString("url"))
            } catch (e: Exception) {
                throw BridgeException("invalid_url")
            }
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") {
                throw BridgeException("invalid_url")
            }
            postMain {
                try {
                    activity.startActivity(Intent(Intent.ACTION_VIEW, uri)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: ActivityNotFoundException) {
                    // No handler installed: contract has no matching error code,
                    // stay silent instead of reporting a wrong one.
                }
            }
            ok(JSONObject())
        }

        // pickFile / pickDirectory are handled in invoke() (SAF suspension).
        else -> throw BridgeException("unsupported_method")
    }

    // ------------------------------------------------------------------
    // SAF pickers
    // ------------------------------------------------------------------

    private fun startPickFile(args: JSONObject, callbackId: String) {
        val code = requestSeq.incrementAndGet()
        val extensions = mutableListOf<String>()
        val arr = args.optJSONArray("extensions")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val ext = arr.optString(i).trim().trimStart('.').lowercase()
                if (ext.isNotEmpty()) extensions.add(ext)
            }
        }
        pending[code] = Pending(callbackId, Kind.PICK_FILE, args, extensions)

        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            if (extensions.isNotEmpty()) {
                val mimeTypes = extensions.mapNotNull { EXT_MIME[it] }.distinct()
                if (mimeTypes.isNotEmpty()) {
                    putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toTypedArray())
                }
            }
            addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            activity.startActivityForResult(intent, code)
        } catch (e: ActivityNotFoundException) {
            pending.remove(code)
            callbackOnce(callbackId, failure("io_error"))
        }
    }

    private fun startPickDirectory(callbackId: String) {
        val code = requestSeq.incrementAndGet()
        pending[code] = Pending(callbackId, Kind.PICK_DIRECTORY)
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        }
        try {
            activity.startActivityForResult(intent, code)
        } catch (e: ActivityNotFoundException) {
            pending.remove(code)
            callbackOnce(callbackId, failure("io_error"))
        }
    }

    private fun handlePickedFile(uri: Uri, extensions: List<String>): JSONObject {
        val displayName = displayNameOf(uri)
        if (extensions.isNotEmpty()) {
            val ext = displayName.substringAfterLast('.', "").lowercase()
            if (ext !in extensions) throw BridgeException("unsupported_type")
        }
        val bytes = try {
            val buffer = ByteArrayOutputStream()
            context.contentResolver.openInputStream(uri)?.use { it.copyTo(buffer) }
                ?: throw BridgeException("io_error")
            buffer.toByteArray()
        } catch (e: BridgeException) {
            throw e
        } catch (e: IOException) {
            throw BridgeException("io_error")
        }
        val content = decodeUtf8(bytes)

        if (!documentsRoot.exists() && !documentsRoot.mkdirs()) {
            throw BridgeException("permission_denied")
        }
        val target = uniqueFile(File(documentsRoot, safeFileName(displayName)))
        try {
            FileOutputStream(target).use { it.write(bytes) }
        } catch (e: IOException) {
            throw BridgeException("io_error")
        }
        return ok(JSONObject()
            .put("path", target.absolutePath)
            .put("name", target.name)
            .put("content", content))
    }

    private fun handlePickedDirectory(treeUri: Uri): JSONObject {
        if (!documentsRoot.exists() && !documentsRoot.mkdirs()) {
            throw BridgeException("permission_denied")
        }
        val dirName = safeFileName(displayNameOf(treeUri))
        val target = uniqueDirectory(File(documentsRoot, dirName))
        if (!target.mkdirs()) throw BridgeException("io_error")

        val rootDocId = try {
            DocumentsContract.getTreeDocumentId(treeUri)
        } catch (e: Exception) {
            throw BridgeException("invalid_path")
        }
        copyTree(treeUri, rootDocId, target, 0, IntArray(1))
        return ok(JSONObject()
            .put("path", target.absolutePath)
            .put("name", target.name))
    }

    private fun copyTree(
        treeUri: Uri,
        docId: String,
        destDir: File,
        depth: Int,
        counter: IntArray,
    ) {
        if (depth > MAX_TREE_DEPTH || counter[0] >= MAX_TREE_ENTRIES) return
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
        val cursor = try {
            context.contentResolver.query(
                childrenUri,
                arrayOf(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                ),
                null,
                null,
                null,
            )
        } catch (e: Exception) {
            throw BridgeException("io_error")
        }
        cursor?.use { c ->
            while (c.moveToNext() && counter[0] < MAX_TREE_ENTRIES) {
                val childId = c.getString(0) ?: continue
                val childName = c.getString(1) ?: continue
                val mime = c.getString(2) ?: ""
                counter[0]++

                val childUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId)
                if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                    val subDir = File(destDir, safeFileName(childName))
                    if (subDir.exists() || subDir.mkdirs()) {
                        copyTree(treeUri, childId, subDir, depth + 1, counter)
                    }
                } else {
                    val out = File(destDir, safeFileName(childName))
                    context.contentResolver.openInputStream(childUri)?.use { input ->
                        FileOutputStream(out).use { input.copyTo(it) }
                    }
                }
            }
        }
    }

    private fun grantPersistableUri(uri: Uri) {
        try {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            context.contentResolver.takePersistableUriPermission(uri, flags)
        } catch (e: SecurityException) {
            // Some providers do not support persistable grants.
        }
    }

    private fun displayNameOf(uri: Uri): String {
        val cursor = try {
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null,
            )
        } catch (e: Exception) {
            null
        }
        cursor?.use {
            if (it.moveToFirst()) {
                val index = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0) {
                    val name = it.getString(index)
                    if (!name.isNullOrBlank()) return name
                }
            }
        }
        return uri.lastPathSegment ?: "file"
    }

    // ------------------------------------------------------------------
    // exportFile
    // ------------------------------------------------------------------

    private fun needWritePermission(): Boolean =
        Build.VERSION.SDK_INT <= Build.VERSION_CODES.P &&
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.WRITE_EXTERNAL_STORAGE,
            ) != PackageManager.PERMISSION_GRANTED

    @Suppress("DEPRECATION")
    private fun exportLegacy(name: String, bytes: ByteArray): String {
        val downloads = Environment.getExternalStoragePublicDirectory(
            Environment.DIRECTORY_DOWNLOADS,
        )
        if (!downloads.exists() && !downloads.mkdirs()) throw BridgeException("io_error")
        val target = uniqueFile(File(downloads, name))
        try {
            FileOutputStream(target).use { it.write(bytes) }
        } catch (e: IOException) {
            throw BridgeException("io_error")
        }
        return target.absolutePath
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun exportViaMediaStore(name: String, mime: String, bytes: ByteArray): String {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, mime)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = try {
            resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        } catch (e: Exception) {
            throw BridgeException("io_error")
        } ?: throw BridgeException("io_error")

        try {
            resolver.openOutputStream(uri)?.use { it.write(bytes) }
                ?: throw BridgeException("io_error")
            val done = ContentValues().apply {
                put(MediaStore.Downloads.IS_PENDING, 0)
            }
            resolver.update(uri, done, null, null)
        } catch (e: BridgeException) {
            resolver.delete(uri, null, null)
            throw e
        } catch (e: Throwable) {
            resolver.delete(uri, null, null)
            throw BridgeException("io_error")
        }
        // On API 29+ a physical path is not available; the MediaStore URI is
        // the stable identifier returned as `path`.
        return uri.toString()
    }

    // ------------------------------------------------------------------
    // Path sandbox helpers
    // ------------------------------------------------------------------

    /**
     * Resolves a H5 path to a canonical file strictly inside [sandboxRoot].
     * - absolute physical path already inside the sandbox -> accepted as-is
     * - other absolute paths (e.g. "/docs/a.md") -> treated as virtual paths
     *   relative to [documentsRoot]
     * - relative paths -> relative to [documentsRoot]
     * - ".." escaping above the sandbox root -> null (invalid_path)
     */
    private fun resolvePath(path: String?): File? {
        if (path.isNullOrBlank()) return null
        val input = path.replace('\\', '/')
        val root = sandboxRoot
        val candidate = File(input)
        var relative = input

        if (candidate.isAbsolute) {
            val canonical = try {
                candidate.canonicalFile
            } catch (e: IOException) {
                return null
            }
            if (canonical == root || canonical.path.startsWith(root.path + File.separator)) {
                return canonical
            }
            relative = input.trimStart('/')
        }

        val stack = ArrayDeque<String>()
        val baseRelative = try {
            documentsRoot.canonicalFile.path
                .removePrefix(root.path)
                .trimStart(File.separatorChar)
        } catch (e: IOException) {
            return null
        }
        if (baseRelative.isNotEmpty()) {
            baseRelative.split('/').filter { it.isNotEmpty() }.forEach { stack.addLast(it) }
        }
        for (segment in relative.split('/')) {
            when (segment) {
                "", "." -> continue
                ".." -> {
                    if (stack.isEmpty()) return null
                    stack.removeLast()
                }
                else -> stack.addLast(segment)
            }
        }

        val resolved = File(root, stack.joinToString(File.separator))
        val canonical = try {
            resolved.canonicalFile
        } catch (e: IOException) {
            return null
        }
        if (canonical != root && !canonical.path.startsWith(root.path + File.separator)) {
            return null
        }
        return canonical
    }

    private fun canonicalOf(file: File): File = try {
        file.canonicalFile
    } catch (e: IOException) {
        file.absoluteFile
    }

    private fun isValidLeafName(name: String): Boolean =
        name.isNotBlank() &&
            name != "." &&
            name != ".." &&
            !name.contains('/') &&
            !name.contains('\\') &&
            !name.contains('\u0000')

    /** Atomic replace: temp file in same directory, fsync, then move/rename. */
    private fun atomicWrite(target: File, bytes: ByteArray) {
        val parent = target.parentFile ?: throw BridgeException("invalid_path")
        if (!parent.exists() && !parent.mkdirs()) throw BridgeException("permission_denied")
        val tmp = File(parent, ".mdev-${UUID.randomUUID()}.tmp")
        try {
            FileOutputStream(tmp).use { out ->
                out.write(bytes)
                out.flush()
                try {
                    out.fd.sync()
                } catch (e: IOException) {
                    // Sync is best effort; the rename semantics still hold.
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                moveAtomically(tmp, target)
            } else if (!tmp.renameTo(target)) {
                FileOutputStream(target).use { it.write(bytes) }
            }
        } catch (e: BridgeException) {
            throw e
        } catch (e: Throwable) {
            throw BridgeException("io_error")
        } finally {
            if (tmp.exists()) tmp.delete()
        }
    }

    @RequiresApi(Build.VERSION_CODES.O)
    private fun moveAtomically(tmp: File, target: File) {
        try {
            Files.move(
                tmp.toPath(),
                target.toPath(),
                StandardCopyOption.REPLACE_EXISTING,
                StandardCopyOption.ATOMIC_MOVE,
            )
        } catch (e: AtomicMoveNotSupportedException) {
            Files.move(
                tmp.toPath(),
                target.toPath(),
                StandardCopyOption.REPLACE_EXISTING,
            )
        }
    }

    /** Strict UTF-8; NUL bytes or malformed sequences mean binary data. */
    private fun decodeUtf8(bytes: ByteArray): String {
        if (bytes.isEmpty()) return ""
        for (byte in bytes) {
            if (byte == 0.toByte()) throw BridgeException("unsupported_type")
        }
        val decoder = StandardCharsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        return try {
            decoder.decode(ByteBuffer.wrap(bytes)).toString()
        } catch (e: CharacterCodingException) {
            throw BridgeException("unsupported_type")
        }
    }

    private fun uniqueFile(base: File): File {
        if (!base.exists()) return base
        val stem = base.nameWithoutExtension
        val suffix = base.extension.let { if (it.isEmpty()) "" else ".$it" }
        for (i in 1..999) {
            val candidate = File(base.parentFile, "$stem-$i$suffix")
            if (!candidate.exists()) return candidate
        }
        return File(base.parentFile, "$stem-${UUID.randomUUID()}$suffix")
    }

    private fun uniqueDirectory(base: File): File {
        if (!base.exists()) return base
        for (i in 1..999) {
            val candidate = File(base.parentFile, "${base.name}-$i")
            if (!candidate.exists()) return candidate
        }
        return File(base.parentFile, "${base.name}-${UUID.randomUUID()}")
    }

    // ------------------------------------------------------------------
    // Result / callback plumbing
    // ------------------------------------------------------------------

    private fun ok(data: Any): JSONObject =
        JSONObject().put("success", true).put("data", data)

    private fun failure(code: String): JSONObject =
        JSONObject().put("success", false).put("error", code)

    private fun postMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            mainHandler.post(block)
        }
    }

    private fun callbackOnce(callbackId: String, result: JSONObject) {
        callbackOnce(callbackId, result.toString())
    }

    /**
     * Guarantees exactly one main-thread callback per callbackId.
     * callbackId is JSON-quoted so it cannot inject JavaScript.
     */
    private fun callbackOnce(callbackId: String, resultJson: String) {
        if (!callbackGuard.add(callbackId)) return
        val js = "window.__MdEvBridgeCallback(${JSONObject.quote(callbackId)}, $resultJson)"
        mainHandler.post {
            webView.evaluateJavascript(js, null)
        }
    }

    companion object {
        const val THREAD_COUNT = 4
        const val KEY_SETTINGS = "settings"
        const val MAX_TREE_DEPTH = 8
        const val MAX_TREE_ENTRIES = 500

        val EXT_MIME = mapOf(
            "md" to "text/markdown",
            "markdown" to "text/markdown",
            "txt" to "text/plain",
            "text" to "text/plain",
            "log" to "text/plain",
            "json" to "application/json",
            "xml" to "text/xml",
            "csv" to "text/csv",
            "html" to "text/html",
            "htm" to "text/html",
            "yaml" to "text/yaml",
            "yml" to "text/yaml",
        )

        fun safeFileName(name: String): String {
            val base = File(name.replace('\\', '/')).name
            val cleaned = base.replace(Regex("[\\\\/:*?\"<>|]"), "_").trim().take(80)
            return if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") {
                "export.md"
            } else {
                cleaned
            }
        }
    }
}
