package switchyard.core

/**
 * A small, dependency-free JSON reader and writer.
 *
 * Values are: null, Boolean, Double/Long (numbers), String, List<Any?>, Map<String, Any?>.
 * It exists so the core (registry, hook events, bridge messages) can be tested without the IDE.
 */
object Json {
    class ParseException(message: String, val position: Int) : RuntimeException("$message at $position")

    fun parse(text: String): Any? {
        val parser = Parser(text)
        parser.skipWhitespace()
        val value = parser.readValue()
        parser.skipWhitespace()
        if (!parser.atEnd()) throw ParseException("Unexpected trailing content", parser.position)
        return value
    }

    /** Parses [text] as an object, or returns null if it is not valid JSON or not an object. */
    @Suppress("UNCHECKED_CAST")
    fun parseObjectOrNull(text: String): Map<String, Any?>? =
        try {
            parse(text) as? Map<String, Any?>
        } catch (e: ParseException) {
            null
        }

    fun write(value: Any?, pretty: Boolean = false): String {
        val sb = StringBuilder()
        writeValue(sb, value, pretty, 0)
        return sb.toString()
    }

    private fun writeValue(sb: StringBuilder, value: Any?, pretty: Boolean, depth: Int) {
        when (value) {
            null -> sb.append("null")
            is Boolean -> sb.append(value)
            is Int, is Long -> sb.append(value.toString())
            is Double -> sb.append(if (value % 1.0 == 0.0 && Math.abs(value) < 1e15) value.toLong().toString() else value.toString())
            is Float -> sb.append(value.toString())
            is String -> writeString(sb, value)
            is Map<*, *> -> {
                if (value.isEmpty()) {
                    sb.append("{}")
                    return
                }
                sb.append('{')
                var first = true
                for ((k, v) in value) {
                    if (!first) sb.append(',')
                    first = false
                    newline(sb, pretty, depth + 1)
                    writeString(sb, k.toString())
                    sb.append(if (pretty) ": " else ":")
                    writeValue(sb, v, pretty, depth + 1)
                }
                newline(sb, pretty, depth)
                sb.append('}')
            }
            is Iterable<*> -> {
                val items = value.toList()
                if (items.isEmpty()) {
                    sb.append("[]")
                    return
                }
                sb.append('[')
                var first = true
                for (v in items) {
                    if (!first) sb.append(',')
                    first = false
                    newline(sb, pretty, depth + 1)
                    writeValue(sb, v, pretty, depth + 1)
                }
                newline(sb, pretty, depth)
                sb.append(']')
            }
            else -> writeString(sb, value.toString())
        }
    }

    private fun newline(sb: StringBuilder, pretty: Boolean, depth: Int) {
        if (!pretty) return
        sb.append('\n')
        repeat(depth) { sb.append("  ") }
    }

    private fun writeString(sb: StringBuilder, s: String) {
        sb.append('"')
        for (c in s) {
            when (c) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                '\b' -> sb.append("\\b")
                '\u000C' -> sb.append("\\f")
                else -> if (c < ' ') sb.append(String.format("\\u%04x", c.code)) else sb.append(c)
            }
        }
        sb.append('"')
    }

    private class Parser(private val s: String) {
        var position = 0
            private set

        fun atEnd() = position >= s.length

        fun skipWhitespace() {
            while (position < s.length && s[position].isWhitespace()) position++
        }

        fun readValue(): Any? {
            skipWhitespace()
            if (atEnd()) throw ParseException("Unexpected end of input", position)
            return when (val c = s[position]) {
                '{' -> readObject()
                '[' -> readArray()
                '"' -> readString()
                't' -> literal("true", true)
                'f' -> literal("false", false)
                'n' -> literal("null", null)
                else -> if (c == '-' || c.isDigit()) readNumber() else throw ParseException("Unexpected character '$c'", position)
            }
        }

        private fun literal(word: String, value: Any?): Any? {
            if (!s.startsWith(word, position)) throw ParseException("Invalid literal", position)
            position += word.length
            return value
        }

        private fun readObject(): Map<String, Any?> {
            position++ // {
            val map = LinkedHashMap<String, Any?>()
            skipWhitespace()
            if (peek() == '}') {
                position++
                return map
            }
            while (true) {
                skipWhitespace()
                if (peek() != '"') throw ParseException("Expected string key", position)
                val key = readString()
                skipWhitespace()
                expect(':')
                map[key] = readValue()
                skipWhitespace()
                when (peek()) {
                    ',' -> position++
                    '}' -> {
                        position++
                        return map
                    }
                    else -> throw ParseException("Expected ',' or '}'", position)
                }
            }
        }

        private fun readArray(): List<Any?> {
            position++ // [
            val list = ArrayList<Any?>()
            skipWhitespace()
            if (peek() == ']') {
                position++
                return list
            }
            while (true) {
                list.add(readValue())
                skipWhitespace()
                when (peek()) {
                    ',' -> position++
                    ']' -> {
                        position++
                        return list
                    }
                    else -> throw ParseException("Expected ',' or ']'", position)
                }
            }
        }

        private fun readString(): String {
            position++ // opening quote
            val sb = StringBuilder()
            while (true) {
                if (atEnd()) throw ParseException("Unterminated string", position)
                val c = s[position++]
                when (c) {
                    '"' -> return sb.toString()
                    '\\' -> {
                        if (atEnd()) throw ParseException("Bad escape", position)
                        when (val e = s[position++]) {
                            '"' -> sb.append('"')
                            '\\' -> sb.append('\\')
                            '/' -> sb.append('/')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'u' -> {
                                if (position + 4 > s.length) throw ParseException("Bad unicode escape", position)
                                val hex = s.substring(position, position + 4)
                                sb.append(hex.toIntOrNull(16)?.toChar() ?: throw ParseException("Bad unicode escape", position))
                                position += 4
                            }
                            else -> throw ParseException("Bad escape '\\$e'", position)
                        }
                    }
                    else -> sb.append(c)
                }
            }
        }

        private fun readNumber(): Any {
            val start = position
            if (peek() == '-') position++
            while (!atEnd() && (s[position].isDigit() || s[position] in ".eE+-")) position++
            val text = s.substring(start, position)
            return text.toLongOrNull() ?: text.toDoubleOrNull() ?: throw ParseException("Bad number '$text'", start)
        }

        private fun peek(): Char = if (atEnd()) '\u0000' else s[position]

        private fun expect(c: Char) {
            if (peek() != c) throw ParseException("Expected '$c'", position)
            position++
        }
    }
}

// --- Typed accessors for parsed JSON ---------------------------------------------------------

@Suppress("UNCHECKED_CAST")
fun Map<String, Any?>.obj(key: String): Map<String, Any?>? = this[key] as? Map<String, Any?>

@Suppress("UNCHECKED_CAST")
fun Map<String, Any?>.list(key: String): List<Any?> = this[key] as? List<Any?> ?: emptyList()

fun Map<String, Any?>.str(key: String): String? = this[key] as? String

fun Map<String, Any?>.int(key: String, default: Int = 0): Int = (this[key] as? Number)?.toInt() ?: default

fun Map<String, Any?>.long(key: String, default: Long = 0): Long = (this[key] as? Number)?.toLong() ?: default

fun Map<String, Any?>.bool(key: String, default: Boolean = false): Boolean = this[key] as? Boolean ?: default
