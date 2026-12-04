package com.wavrel.relay

import java.lang.reflect.Constructor
import java.lang.reflect.Method
import java.lang.reflect.Modifier
import java.lang.reflect.Proxy

/**
 * Calls into Rokid's CXR-L SDK by name.
 *
 * Rokid has not published a stable API reference for CXR-L, and the community notes that
 * reconstructed it from the AARs show it changing between 1.0.x releases: the authorization call
 * later takes a list of permissions, a session callback arrived in 1.0.4, and the custom-view calls
 * are named `openCustomView` in some builds and `customViewOpen` in others. Calling by name lets one
 * relay build work with any of them, and report which piece is missing instead of crashing.
 *
 * Kept free of Android and SDK types so it can be unit tested with stand-in classes.
 */
object Sdk {
    fun cls(vararg names: String): Class<*>? = names.firstNotNullOfOrNull {
        try { Class.forName(it) } catch (e: Throwable) { null }
    }

    /** The first public method named one of [names] (in that order) whose parameters accept [args]; null matches any reference type. */
    fun method(target: Class<*>, names: List<String>, args: List<Any?>): Method? {
        for (name in names) {
            target.methods.firstOrNull { it.name == name && it.parameterTypes.size == args.size && accepts(it.parameterTypes, args) }?.let { return it }
        }
        return null
    }

    fun accepts(types: Array<Class<*>>, args: List<Any?>): Boolean = types.indices.all { i ->
        val a = args[i]
        val t = box(types[i])
        if (a == null) !types[i].isPrimitive else t.isInstance(a)
    }

    private fun box(t: Class<*>): Class<*> = if (!t.isPrimitive) t else when (t) {
        java.lang.Boolean.TYPE -> java.lang.Boolean::class.java
        java.lang.Integer.TYPE -> java.lang.Integer::class.java
        java.lang.Long.TYPE -> java.lang.Long::class.java
        java.lang.Float.TYPE -> java.lang.Float::class.java
        java.lang.Double.TYPE -> java.lang.Double::class.java
        java.lang.Short.TYPE -> java.lang.Short::class.java
        java.lang.Byte.TYPE -> java.lang.Byte::class.java
        else -> java.lang.Character::class.java
    }

    /** Who to call [m] on: nothing for a static method, else a Kotlin `object`'s instance or a companion. */
    fun receiver(owner: Class<*>, m: Method): Any? {
        if (Modifier.isStatic(m.modifiers)) return null
        for (field in listOf("INSTANCE", "Companion")) {
            try { return owner.getField(field).get(null) } catch (e: Throwable) {}
        }
        return null
    }

    /** A stand-in for an SDK callback interface: [handle] gets the method name and arguments; the return value is the type's default. */
    fun proxy(iface: Class<*>, handle: (String, Array<Any?>) -> Unit): Any =
        Proxy.newProxyInstance(iface.classLoader, arrayOf(iface)) { self, m, a ->
            when (m.name) {
                "equals" -> self === a?.getOrNull(0)
                "hashCode" -> System.identityHashCode(self)
                "toString" -> "WavrelRelay." + iface.simpleName
                else -> {
                    handle(m.name, a ?: emptyArray())
                    defaultFor(m.returnType)
                }
            }
        }

    fun defaultFor(t: Class<*>): Any? = when (t) {
        java.lang.Boolean.TYPE -> false
        java.lang.Integer.TYPE -> 0
        java.lang.Long.TYPE -> 0L
        java.lang.Float.TYPE -> 0f
        java.lang.Double.TYPE -> 0.0
        java.lang.Short.TYPE -> 0.toShort()
        java.lang.Byte.TYPE -> 0.toByte()
        java.lang.Character.TYPE -> '\u0000'
        else -> null
    }

    fun enumConst(enumType: Class<*>, name: String): Any? =
        enumType.enumConstants?.firstOrNull { (it as Enum<*>).name == name }

    /** True when a call reports success: `true`, a status named like SUCCEED or SUCCESS, or no result at all (the callback says). */
    fun ok(v: Any?): Boolean = when (v) {
        null, Unit -> true
        is Boolean -> v
        is Enum<*> -> v.name.contains("SUCC")
        else -> true
    }

    /**
     * A short, safe description of a value an SDK call returned or a callback passed, for the
     * diagnostics text: numbers, true/false and status names as they are, a short string in quotes,
     * and anything longer or any object only by its size or type, so a token never ends up there.
     */
    fun describe(v: Any?): String = when (v) {
        null -> "null"
        Unit -> "done"
        is Boolean, is Number -> v.toString()
        is Enum<*> -> v.name
        is String -> if (v.length <= 32) "\"$v\"" else "text[${v.length}]"
        is ByteArray -> "bytes[${v.size}]"
        else -> v.javaClass.simpleName.ifEmpty { "object" }
    }

    /** The token in an authorization result: a string, or an object with `token` / `getToken()`. */
    fun token(result: Any?): String? {
        if (result == null) return null
        if (result is String) return result.takeIf { it.isNotBlank() }
        val c = result.javaClass
        val v = try { c.getMethod("getToken").invoke(result) } catch (e: Throwable) {
            try { c.getDeclaredField("token").apply { isAccessible = true }.get(result) } catch (e2: Throwable) { null }
        }
        return (v as? String)?.takeIf { it.isNotBlank() }
    }

    /**
     * The argument for an authorization call's permission parameter: every constant of the permission
     * enum (as an array or a list), since the relay needs the screen and nothing is gained by asking
     * the person twice. Null when the parameter is of a type the relay does not know.
     */
    fun permissions(t: Class<*>): Any? {
        if (t.isArray && t.componentType?.isEnum == true) {
            val all = t.componentType.enumConstants ?: return null
            val arr = java.lang.reflect.Array.newInstance(t.componentType, all.size)
            all.forEachIndexed { i, e -> java.lang.reflect.Array.set(arr, i, e) }
            return arr
        }
        if (t.isEnum) return t.enumConstants?.firstOrNull()
        return null
    }

    /**
     * The constructor and arguments for a session of type [typeConst]: the constructor whose first
     * parameter is the session-type enum, with nothing for the optional app package. Kotlin's own
     * default-argument constructors (ending in a marker) are skipped.
     */
    fun session(ctors: Array<Constructor<*>>, typeConst: Any): Pair<Constructor<*>, Array<Any?>>? {
        val usable = ctors.filter { c ->
            val p = c.parameterTypes
            p.isNotEmpty() && p[0].isInstance(typeConst) && p.last().name != "kotlin.jvm.internal.DefaultConstructorMarker" &&
                p.drop(1).all { !it.isPrimitive }
        }.minByOrNull { it.parameterTypes.size } ?: return null
        val args = arrayOfNulls<Any?>(usable.parameterTypes.size)
        args[0] = typeConst
        return usable to args
    }
}
